"""
sakuzu 生徒AI（Qwen2.5-VL-3B-Instruct 等のマルチモーダルモデル）を
Google Colab（T4 16GB / L4 / A100）で 4bit QLoRA 学習するためのスクリプト。

Google Colab での実行例:
    1. 必要パッケージのインストール:
         !pip install -q "transformers>=4.49.0" "peft>=0.14.0" "accelerate>=1.3.0" \
             "bitsandbytes>=0.45.0" "qwen-vl-utils" "pillow"
    2. dataset_ai と dataset_vlm を Colab / Google Drive へ配置して学習を実行:
         !python tools/train_student_vlm.py \
             --train-jsonl dataset_vlm/train.jsonl \
             --val-jsonl dataset_vlm/val.jsonl \
             --image-root dataset_ai \
             --output-dir checkpoints/student_qwen25vl_3b \
             --epochs 3 --batch-size 1 --grad-accum 8

ローカルでのデータ確認（GPU不要）:
    python tools/train_student_vlm.py \
        --train-jsonl tmp/vlm_preview/train.jsonl \
        --image-root tmp/ai_preview \
        --dry-run
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    """JSONLファイルを読み込み、辞書リストとして返す。"""
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            stripped = line.strip()
            if stripped:
                rows.append(json.loads(stripped))
    return rows


def resolve_image_path(image_root: Path, rel_image: str) -> Path:
    """サンプル内の相対画像パスを実ファイルパスへ解決する。"""
    p = Path(rel_image)
    if p.is_absolute():
        return p
    return image_root / p


def run_dry_check(train_rows: list[dict[str, Any]], val_rows: list[dict[str, Any]], image_root: Path) -> None:
    """GPUやPyTorchを使わずにJSONLと画像ファイルの整合性を検証する。"""
    missing = 0
    for row in train_rows + val_rows:
        img_path = resolve_image_path(image_root, row["image"])
        if not img_path.exists():
            missing += 1

    print(f"[dry-run] train_samples={len(train_rows)}, val_samples={len(val_rows)}, missing_images={missing}")
    if train_rows:
        sample = train_rows[0]
        user_msg = sample["messages"][1]["content"][1]["text"]
        ans_msg = sample["messages"][2]["content"][0]["text"]
        print("[dry-run] sample[0] image:", sample["image"])
        print("[dry-run] sample[0] mode:", sample["mode"])
        print("[dry-run] sample[0] user prompt:\n" + user_msg)
        print("[dry-run] sample[0] target action:", ans_msg)


def train_vlm(args: argparse.Namespace) -> None:
    """Qwen2.5-VL を 4bit QLoRA でファインチューニングする。"""
    import torch
    from PIL import Image
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
    from transformers import (
        AutoModelForImageTextToText,
        AutoProcessor,
        BitsAndBytesConfig,
        Trainer,
        TrainingArguments,
    )

    train_rows = load_jsonl(Path(args.train_jsonl))
    val_rows = load_jsonl(Path(args.val_jsonl)) if args.val_jsonl and Path(args.val_jsonl).exists() else []
    image_root = Path(args.image_root)

    if not train_rows:
        raise SystemExit("train.jsonl が空です。")

    compute_dtype = torch.bfloat16 if torch.cuda.is_available() and torch.cuda.is_bf16_supported() else torch.float16

    quant_config = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_use_double_quant=True,
        bnb_4bit_compute_dtype=compute_dtype,
    )

    processor = AutoProcessor.from_pretrained(
        args.model,
        min_pixels=args.min_pixels,
        max_pixels=args.max_pixels,
    )

    model = AutoModelForImageTextToText.from_pretrained(
        args.model,
        quantization_config=quant_config,
        device_map="auto",
        dtype=compute_dtype,
    )
    model.config.use_cache = False
    model = prepare_model_for_kbit_training(model)

    lora_config = LoraConfig(
        r=args.lora_r,
        lora_alpha=args.lora_alpha,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    )
    model = get_peft_model(model, lora_config)
    model.print_trainable_parameters()

    class SakuzuVlmDataset(torch.utils.data.Dataset):
        """sakuzu VLM サンプルを保持するデータセット。"""

        def __init__(self, rows: list[dict[str, Any]]) -> None:
            self.rows = rows

        def __len__(self) -> int:
            return len(self.rows)

        def __getitem__(self, idx: int) -> dict[str, Any]:
            return self.rows[idx]

    def collate_fn(examples: list[dict[str, Any]]) -> dict[str, Any]:
        """マルチモーダル入力をトークナイズし、assistant応答部分のみ損失計算対象にする。"""
        full_texts: list[str] = []
        prompt_texts: list[str] = []
        images: list[Image.Image] = []

        for ex in examples:
            img = Image.open(resolve_image_path(image_root, ex["image"])).convert("RGB")
            images.append(img)

            messages = ex["messages"]
            full_text = processor.apply_chat_template(
                messages,
                tokenize=False,
                add_generation_prompt=False,
            )
            prompt_text = processor.apply_chat_template(
                messages[:-1],
                tokenize=False,
                add_generation_prompt=True,
            )
            full_texts.append(full_text)
            prompt_texts.append(prompt_text)

        batch = processor(
            text=full_texts,
            images=images,
            padding=True,
            return_tensors="pt",
        )
        prompt_batch = processor(
            text=prompt_texts,
            images=images,
            padding=True,
            return_tensors="pt",
        )

        labels = batch["input_ids"].clone()
        pad_id = processor.tokenizer.pad_token_id
        if pad_id is not None:
            labels[labels == pad_id] = -100

        for i in range(len(examples)):
            prompt_len = int((prompt_batch["attention_mask"][i] == 1).sum().item())
            labels[i, :prompt_len] = -100

        batch["labels"] = labels
        return batch

    training_args = TrainingArguments(
        output_dir=args.output_dir,
        num_train_epochs=args.epochs,
        per_device_train_batch_size=args.batch_size,
        per_device_eval_batch_size=args.batch_size,
        gradient_accumulation_steps=args.grad_accum,
        learning_rate=args.lr,
        warmup_steps=10,
        lr_scheduler_type="cosine",
        logging_steps=10,
        save_strategy="epoch",
        eval_strategy="epoch" if val_rows else "no",
        bf16=(compute_dtype == torch.bfloat16),
        fp16=(compute_dtype == torch.float16),
        gradient_checkpointing=True,
        remove_unused_columns=False,
        dataloader_pin_memory=False,
        report_to="none",
    )

    trainer = Trainer(
        model=model,
        args=training_args,
        train_dataset=SakuzuVlmDataset(train_rows),
        eval_dataset=SakuzuVlmDataset(val_rows) if val_rows else None,
        data_collator=collate_fn,
    )

    trainer.train()

    out_path = Path(args.output_dir)
    out_path.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(out_path)
    processor.save_pretrained(out_path)
    print(f"Saved LoRA adapter and processor to: {out_path}")


def main() -> None:
    """CLI引数を解析して検証または学習を実行する。"""
    parser = argparse.ArgumentParser(description="Train sakuzu student VLM with 4-bit QLoRA")
    parser.add_argument(
        "--model",
        default="Qwen/Qwen2.5-VL-3B-Instruct",
        help="ベースとなるHuggingFace VLMモデル名（既定: Qwen/Qwen2.5-VL-3B-Instruct）",
    )
    parser.add_argument("--train-jsonl", required=True, help="学習用 train.jsonl のパス")
    parser.add_argument("--val-jsonl", default=None, help="検証用 val.jsonl のパス（省略可）")
    parser.add_argument("--image-root", default="dataset_ai", help="画像相対パスの基準ディレクトリ")
    parser.add_argument("--output-dir", default="checkpoints/student_vlm", help="LoRAアダプタ出力先")
    parser.add_argument("--epochs", type=float, default=3.0, help="エポック数（既定: 3.0）")
    parser.add_argument("--batch-size", type=int, default=1, help="1デバイスあたりのバッチサイズ（既定: 1）")
    parser.add_argument("--grad-accum", type=int, default=8, help="勾配蓄積ステップ数（既定: 8）")
    parser.add_argument("--lr", type=float, default=2e-4, help="学習率（既定: 2e-4）")
    parser.add_argument("--lora-r", type=int, default=16, help="LoRAランク r（既定: 16）")
    parser.add_argument("--lora-alpha", type=int, default=32, help="LoRA alpha（既定: 32）")
    parser.add_argument("--min-pixels", type=int, default=224 * 224, help="VLM画像最小ピクセル数")
    parser.add_argument("--max-pixels", type=int, default=672 * 672, help="VLM画像最大ピクセル数")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="学習は行わず、JSONLと画像パスの整合性およびサンプル形式のみ確認する",
    )
    args = parser.parse_args()

    if args.dry_run:
        train_rows = load_jsonl(Path(args.train_jsonl))
        val_rows = load_jsonl(Path(args.val_jsonl)) if args.val_jsonl and Path(args.val_jsonl).exists() else []
        run_dry_check(train_rows, val_rows, Path(args.image_root))
        return

    train_vlm(args)


if __name__ == "__main__":
    main()
