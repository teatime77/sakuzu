"""
非言語・純粋視覚（図形的直観）生徒AI（VisualGeometryNet）の学習スクリプト。

特徴:
    - LLM・テキスト・定理名・数式・shapeIdラベルを一切使用しない。
    - 入力は「直前フレーム画像 + 現在フレーム画像（純粋な図形PNG）」と「現在選択中のツール番号」のみ。
    - 出力は:
        1. op_head: 次の行動種別（tool / click / enum / done）
        2. tool_head: 選択するツールボタン番号
        3. click_heatmap_head: U-Net 空間デコーダによる 64x64 の2次元クリック位置確率マップ
        4. enum_head: メニュー選択の離散ID
    - 軽量（約600万パラメータ）なため、Google Colab T4 GPU でも数分で学習完了する。

使い方（Google Colab / ローカル GPU）:
    python tools/train_visual_student.py \
        --dataset-dir dataset_ai_aug \
        --output-dir checkpoints/visual_student \
        --epochs 30 --batch-size 32

ローカルでのデータ確認（PyTorch/GPU不要）:
    python tools/train_visual_student.py --dataset-dir dataset_ai --dry-run
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import random
import re
from typing import Any


OP_TO_ID = {"tool": 0, "click": 1, "enum": 2, "done": 3}
ID_TO_OP = {v: k for k, v in OP_TO_ID.items()}


def base_theorem_group(theorem_dir: Path, dataset_root: Path) -> str:
    """拡張サフィックス（__aug01 等）を除いた元定理グループキーを返す。"""
    rel = theorem_dir.relative_to(dataset_root).as_posix()
    return re.sub(r"__aug\d+$", "", rel)


def collect_visual_samples(
    dataset_root: Path,
    mode_filter: str = "all",
    include_done: bool = True,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """dataset_dir 配下の result.json 群から非言語・純粋視覚サンプルを収集する。"""
    catalog_path = dataset_root / "tool_catalog.json"
    tool_catalog = json.loads(catalog_path.read_text(encoding="utf-8")) if catalog_path.exists() else []
    tool_name_to_idx = {str(item["name"]): int(item["index"]) for item in tool_catalog}
    num_tools = max([int(item["index"]) for item in tool_catalog], default=31) + 1

    theorem_dirs = sorted(p.parent for p in dataset_root.rglob("result.json"))
    enum_values_set: set[int] = set()
    raw_samples: list[dict[str, Any]] = []

    for tdir in theorem_dirs:
        res_path = tdir / "result.json"
        draw_path = tdir / "drawing.json"
        if not res_path.exists():
            continue
        res = json.loads(res_path.read_text(encoding="utf-8"))
        if res.get("status") != "ok":
            continue

        start_idx: int | None = None
        if draw_path.exists():
            draw_data = json.loads(draw_path.read_text(encoding="utf-8"))
            if draw_data.get("theoremStartIndex") is not None:
                start_idx = int(draw_data["theoremStartIndex"])

        steps: list[dict[str, Any]] = res.get("steps", [])
        group_key = base_theorem_group(tdir, dataset_root)
        active_tool_idx = 0
        prev_image_path: Path | None = None

        for idx, st in enumerate(steps):
            op = st.get("op")
            img_rel = st.get("image")
            if not img_rel:
                continue
            curr_image_path = tdir / img_rel
            if not curr_image_path.exists():
                continue
            if prev_image_path is None:
                prev_image_path = curr_image_path

            step_mode = "prove" if (start_idx is not None and idx >= start_idx) else "construct"
            keep = (mode_filter == "all") or (mode_filter == step_mode)

            if keep and op in ("tool", "click", "enum"):
                target_tool = -1
                target_x: float | None = None
                target_y: float | None = None
                target_enum: int | None = None

                if op == "tool":
                    t_idx = st.get("tool_index")
                    if t_idx is None or int(t_idx) < 0:
                        t_name = st.get("tool_name")
                        t_idx = tool_name_to_idx.get(str(t_name), 0)
                    target_tool = int(t_idx)
                    if target_tool >= num_tools:
                        num_tools = target_tool + 1
                elif op == "click":
                    # AI正方形画像上の正規化座標を優先し、なければ通常キャンバス正規化座標を使う
                    nx = st.get("ai_norm_x")
                    ny = st.get("ai_norm_y")
                    if nx is None or ny is None:
                        nx = st.get("norm_x")
                        ny = st.get("norm_y")
                    if nx is not None and ny is not None:
                        target_x = float(nx)
                        target_y = float(ny)
                elif op == "enum":
                    ev = st.get("enum_value")
                    if ev is not None:
                        target_enum = int(ev)
                        enum_values_set.add(target_enum)

                valid_sample = (
                    (op == "tool" and target_tool >= 0)
                    or (op == "click" and target_x is not None and target_y is not None and 0.0 <= target_x <= 1.0 and 0.0 <= target_y <= 1.0)
                    or (op == "enum" and target_enum is not None)
                )
                if valid_sample:
                    raw_samples.append({
                        "group": group_key,
                        "prev_image": str(prev_image_path),
                        "curr_image": str(curr_image_path),
                        "active_tool": active_tool_idx,
                        "op": op,
                        "target_tool": target_tool,
                        "target_x": target_x,
                        "target_y": target_y,
                        "target_enum_raw": target_enum,
                    })

            if op == "tool":
                t_idx = st.get("tool_index")
                if t_idx is not None and int(t_idx) >= 0:
                    active_tool_idx = int(t_idx)
            prev_image_path = curr_image_path

        if include_done and res.get("final_image"):
            final_path = tdir / res["final_image"]
            done_mode = "prove" if start_idx is not None else "construct"
            if final_path.exists() and (mode_filter == "all" or mode_filter == done_mode):
                raw_samples.append({
                    "group": group_key,
                    "prev_image": str(prev_image_path or final_path),
                    "curr_image": str(final_path),
                    "active_tool": active_tool_idx,
                    "op": "done",
                    "target_tool": -1,
                    "target_x": None,
                    "target_y": None,
                    "target_enum_raw": None,
                })

    enum_list = sorted(enum_values_set)
    enum_to_class = {v: i for i, v in enumerate(enum_list)}
    for s in raw_samples:
        raw_ev = s["target_enum_raw"]
        s["target_enum_class"] = enum_to_class[raw_ev] if raw_ev is not None else -1

    meta = {
        "num_tools": num_tools,
        "tool_catalog": tool_catalog,
        "enum_values": enum_list,
        "num_enums": max(1, len(enum_list)),
    }
    return raw_samples, meta


def split_by_group(
    samples: list[dict[str, Any]],
    val_ratio: float,
    seed: int,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """元定理グループ単位で train / val に分割する。"""
    groups = sorted({s["group"] for s in samples})
    rng = random.Random(seed)
    rng.shuffle(groups)
    val_count = 0
    if len(groups) >= 2 and val_ratio > 0:
        val_count = max(1, int(round(len(groups) * val_ratio)))
        val_count = min(val_count, len(groups) - 1)
    val_groups = set(groups[:val_count])
    train = [s for s in samples if s["group"] not in val_groups]
    val = [s for s in samples if s["group"] in val_groups]
    return train, val


def build_model_class() -> Any:
    """純粋視覚空間ネットワーク（VisualGeometryNet）のPyTorchモジュールクラスを定義して返す。"""
    import torch
    import torch.nn as nn

    class ConvBlock(nn.Module):
        """Conv2d + BatchNorm + SiLU の基本2層残差ブロック。"""

        def __init__(self, in_ch: int, out_ch: int) -> None:
            super().__init__()
            self.conv1 = nn.Conv2d(in_ch, out_ch, 3, padding=1, bias=False)
            self.bn1 = nn.BatchNorm2d(out_ch)
            self.conv2 = nn.Conv2d(out_ch, out_ch, 3, padding=1, bias=False)
            self.bn2 = nn.BatchNorm2d(out_ch)
            self.act = nn.SiLU(inplace=True)
            self.skip = nn.Conv2d(in_ch, out_ch, 1, bias=False) if in_ch != out_ch else nn.Identity()

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            h = self.act(self.bn1(self.conv1(x)))
            h = self.bn2(self.conv2(h))
            return self.act(h + self.skip(x))

    class VisualGeometryNet(nn.Module):
        """
        言語を一切使わず、(直前画像, 現在画像, 選択中ツールID) から
        次の操作種別・ツールID・64x64空間クリックヒートマップ・メニューIDを出力するネットワーク。
        """

        def __init__(self, num_tools: int, num_enums: int, tool_embed_dim: int = 32) -> None:
            super().__init__()
            self.num_tools = num_tools
            self.num_enums = num_enums
            self.tool_emb = nn.Embedding(num_tools + 1, tool_embed_dim)

            # 入力: 6ch (prev RGB + curr RGB) @ 256x256
            self.enc1 = ConvBlock(6, 48)       # 256 -> pool 128
            self.enc2 = ConvBlock(48, 96)      # 128 -> pool 64
            self.enc3 = ConvBlock(96, 160)     # 64 -> pool 32
            self.enc4 = ConvBlock(160, 256)    # 32 -> pool 16
            self.bottleneck = ConvBlock(256 + tool_embed_dim, 256)  # 16x16
            self.pool = nn.MaxPool2d(2)

            # U-Net デコーダ (16 -> 32 -> 64) で空間クリックヒートマップを生成
            self.up3 = nn.ConvTranspose2d(256, 160, kernel_size=2, stride=2)
            self.dec3 = ConvBlock(160 + 256, 160)  # 32x32 (up3:160 + e4:256)
            self.up2 = nn.ConvTranspose2d(160, 96, kernel_size=2, stride=2)
            self.dec2 = ConvBlock(96 + 160, 96)    # 64x64 (up2:96 + e3:160)
            self.heatmap_head = nn.Conv2d(96, 1, kernel_size=1)

            # グローバル行動ヘッド
            feat_dim = 256 + tool_embed_dim
            self.global_mlp = nn.Sequential(
                nn.Linear(feat_dim, 256),
                nn.SiLU(inplace=True),
                nn.Dropout(0.1),
            )
            self.op_head = nn.Linear(256, len(OP_TO_ID))
            self.tool_head = nn.Linear(256, num_tools)
            self.enum_head = nn.Linear(256, max(1, num_enums))

        def forward(self, img_pair: torch.Tensor, active_tool: torch.Tensor) -> dict[str, torch.Tensor]:
            e1 = self.enc1(img_pair)             # 256x256
            e2 = self.enc2(self.pool(e1))        # 128x128
            e3 = self.enc3(self.pool(e2))        # 64x64
            e4 = self.enc4(self.pool(e3))        # 32x32
            p4 = self.pool(e4)                   # 16x16

            t_emb = self.tool_emb(active_tool.clamp(0, self.num_tools))
            t_map = t_emb[:, :, None, None].expand(-1, -1, p4.shape[2], p4.shape[3])
            b = self.bottleneck(torch.cat([p4, t_map], dim=1))  # 16x16

            # 空間ヒートマップ (64x64)
            d3 = self.dec3(torch.cat([self.up3(b), e4], dim=1))   # 32x32
            d2 = self.dec2(torch.cat([self.up2(d3), e3], dim=1))  # 64x64
            heatmap_logits = self.heatmap_head(d2).squeeze(1)     # (B, 64, 64)

            # グローバル行動分類
            g = b.mean(dim=(2, 3))
            g_feat = self.global_mlp(torch.cat([g, t_emb], dim=1))

            return {
                "op_logits": self.op_head(g_feat),
                "tool_logits": self.tool_head(g_feat),
                "heatmap_logits": heatmap_logits,
                "enum_logits": self.enum_head(g_feat),
            }

    return VisualGeometryNet


def make_gaussian_heatmap(x_norm: float, y_norm: float, grid_size: int = 64, sigma: float = 1.6) -> Any:
    """正規化座標 (x_norm, y_norm) を中心とする 2D ガウシアン確率マップ (grid_size x grid_size) を生成する。"""
    import torch

    xs = torch.arange(grid_size, dtype=torch.float32) + 0.5
    ys = torch.arange(grid_size, dtype=torch.float32) + 0.5
    yy, xx = torch.meshgrid(ys, xs, indexing="ij")
    cx = x_norm * grid_size
    cy = y_norm * grid_size
    dist2 = (xx - cx) ** 2 + (yy - cy) ** 2
    hm = torch.exp(-dist2 / (2.0 * sigma * sigma))
    hm_sum = hm.sum()
    if hm_sum > 0:
        hm = hm / hm_sum
    return hm


def train(args: argparse.Namespace) -> None:
    """VisualGeometryNet を学習し、最良チェックポイントと設定メタデータを保存する。"""
    import torch
    import torch.nn.functional as F
    from PIL import Image
    from torch.utils.data import DataLoader, Dataset

    samples, meta = collect_visual_samples(
        dataset_root=Path(args.dataset_dir),
        mode_filter=args.mode,
        include_done=not args.no_done,
    )
    if not samples:
        raise SystemExit(f"学習可能なサンプルが見つかりません: {args.dataset_dir}")

    train_samples, val_samples = split_by_group(samples, args.val_ratio, args.seed)
    print(
        f"Visual dataset ready: total={len(samples)} (train={len(train_samples)}, val={len(val_samples)}), "
        f"num_tools={meta['num_tools']}, num_enums={meta['num_enums']}"
    )

    img_size = args.img_size
    hm_size = img_size // 4  # 256 -> 64

    class VisualDataset(Dataset):
        """純粋視覚サンプルをテンソルへ変換するデータセット。"""

        def __init__(self, rows: list[dict[str, Any]]) -> None:
            self.rows = rows

        def __len__(self) -> int:
            return len(self.rows)

        def _load_rgb(self, path_str: str) -> torch.Tensor:
            img = Image.open(path_str).convert("RGB").resize((img_size, img_size), Image.BILINEAR)
            data = torch.frombuffer(bytearray(img.tobytes()), dtype=torch.uint8)
            return data.view(img_size, img_size, 3).permute(2, 0, 1).float() / 255.0

        def __getitem__(self, idx: int) -> dict[str, Any]:
            r = self.rows[idx]
            prev_t = self._load_rgb(r["prev_image"])
            curr_t = self._load_rgb(r["curr_image"])
            img_pair = torch.cat([prev_t, curr_t], dim=0)  # (6, H, W)

            has_click = r["op"] == "click" and r["target_x"] is not None and r["target_y"] is not None
            if has_click:
                hm = make_gaussian_heatmap(float(r["target_x"]), float(r["target_y"]), grid_size=hm_size)
                tx = float(r["target_x"])
                ty = float(r["target_y"])
            else:
                hm = torch.zeros((hm_size, hm_size), dtype=torch.float32)
                tx = -1.0
                ty = -1.0

            return {
                "img_pair": img_pair,
                "active_tool": torch.tensor(int(r["active_tool"]), dtype=torch.long),
                "op_id": torch.tensor(OP_TO_ID[r["op"]], dtype=torch.long),
                "tool_id": torch.tensor(int(r["target_tool"]), dtype=torch.long),
                "enum_id": torch.tensor(int(r["target_enum_class"]), dtype=torch.long),
                "heatmap": hm,
                "has_click": torch.tensor(1 if has_click else 0, dtype=torch.bool),
                "tx": torch.tensor(tx, dtype=torch.float32),
                "ty": torch.tensor(ty, dtype=torch.float32),
            }

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    VisualGeometryNet = build_model_class()
    model = VisualGeometryNet(num_tools=meta["num_tools"], num_enums=meta["num_enums"]).to(device)
    total_params = sum(p.numel() for p in model.parameters())
    print(f"Device: {device} | VisualGeometryNet params: {total_params:,}")

    train_loader = DataLoader(VisualDataset(train_samples), batch_size=args.batch_size, shuffle=True, num_workers=2)
    val_loader = DataLoader(VisualDataset(val_samples), batch_size=args.batch_size, shuffle=False, num_workers=2) if val_samples else None

    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, args.epochs))

    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    best_val_loss = math.inf

    def run_epoch(loader: DataLoader, is_train: bool) -> dict[str, float]:
        model.train(is_train)
        loss_sum = 0.0
        n_total = 0
        op_correct = 0
        click_err_sum = 0.0
        click_count = 0

        for batch in loader:
            img_pair = batch["img_pair"].to(device)
            active_tool = batch["active_tool"].to(device)
            op_id = batch["op_id"].to(device)
            tool_id = batch["tool_id"].to(device)
            enum_id = batch["enum_id"].to(device)
            heatmap = batch["heatmap"].to(device)
            has_click = batch["has_click"].to(device)

            with torch.set_grad_enabled(is_train):
                out = model(img_pair, active_tool)
                loss_op = F.cross_entropy(out["op_logits"], op_id)

                tool_mask = op_id == OP_TO_ID["tool"]
                loss_tool = (
                    F.cross_entropy(out["tool_logits"][tool_mask], tool_id[tool_mask])
                    if tool_mask.any()
                    else torch.tensor(0.0, device=device)
                )

                enum_mask = (op_id == OP_TO_ID["enum"]) & (enum_id >= 0)
                loss_enum = (
                    F.cross_entropy(out["enum_logits"][enum_mask], enum_id[enum_mask])
                    if enum_mask.any()
                    else torch.tensor(0.0, device=device)
                )

                if has_click.any():
                    pred_flat = out["heatmap_logits"][has_click].flatten(1)
                    target_flat = heatmap[has_click].flatten(1)
                    log_probs = F.log_softmax(pred_flat, dim=1)
                    loss_hm = -(target_flat * log_probs).sum(dim=1).mean()
                else:
                    loss_hm = torch.tensor(0.0, device=device)

                loss = loss_op + loss_tool + loss_enum + args.heatmap_weight * loss_hm

                if is_train:
                    optimizer.zero_grad()
                    loss.backward()
                    torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
                    optimizer.step()

            bs = img_pair.size(0)
            loss_sum += float(loss.item()) * bs
            n_total += bs
            op_correct += int((out["op_logits"].argmax(dim=1) == op_id).sum().item())

            if has_click.any():
                pred_idx = out["heatmap_logits"][has_click].flatten(1).argmax(dim=1)
                py = (pred_idx // hm_size).float().add(0.5) / hm_size
                px = (pred_idx % hm_size).float().add(0.5) / hm_size
                tx = batch["tx"][has_click.cpu()].to(device)
                ty = batch["ty"][has_click.cpu()].to(device)
                dist = torch.hypot(px - tx, py - ty)
                click_err_sum += float(dist.sum().item())
                click_count += int(dist.numel())

        return {
            "loss": loss_sum / max(1, n_total),
            "op_acc": op_correct / max(1, n_total),
            "click_err": click_err_sum / max(1, click_count) if click_count > 0 else 0.0,
        }

    for epoch in range(1, args.epochs + 1):
        tr = run_epoch(train_loader, is_train=True)
        scheduler.step()
        msg = (
            f"Epoch {epoch:03d}/{args.epochs:03d} | "
            f"train_loss={tr['loss']:.4f} op_acc={tr['op_acc']:.3f} click_err={tr['click_err']:.4f}"
        )
        if val_loader is not None:
            va = run_epoch(val_loader, is_train=False)
            msg += f" | val_loss={va['loss']:.4f} op_acc={va['op_acc']:.3f} click_err={va['click_err']:.4f}"
            score = va["loss"]
        else:
            score = tr["loss"]

        print(msg)

        ckpt = {
            "model_state": model.state_dict(),
            "meta": meta,
            "img_size": img_size,
            "hm_size": hm_size,
            "epoch": epoch,
        }
        torch.save(ckpt, out_dir / "last.pt")
        if score < best_val_loss:
            best_val_loss = score
            torch.save(ckpt, out_dir / "best.pt")

    print(f"Training complete. Best checkpoint saved to: {out_dir / 'best.pt'}")


def main() -> None:
    """CLI引数を解析して検証または純粋視覚モデルの学習を実行する。"""
    parser = argparse.ArgumentParser(description="Train non-linguistic VisualGeometryNet for sakuzu")
    parser.add_argument("--dataset-dir", default="dataset_ai_aug", help="generate_dataset.py --ai-view の出力ディレクトリ")
    parser.add_argument("--output-dir", default="checkpoints/visual_student", help="チェックポイント出力先")
    parser.add_argument("--mode", choices=["all", "construct", "prove"], default="all", help="学習対象モード")
    parser.add_argument("--img-size", type=int, default=256, help="ネットワーク入力画像サイズ（既定: 256）")
    parser.add_argument("--epochs", type=int, default=30, help="エポック数（既定: 30）")
    parser.add_argument("--batch-size", type=int, default=32, help="バッチサイズ（既定: 32）")
    parser.add_argument("--lr", type=float, default=1e-3, help="学習率（既定: 1e-3）")
    parser.add_argument("--heatmap-weight", type=float, default=2.0, help="空間ヒートマップ損失の重み（既定: 2.0）")
    parser.add_argument("--val-ratio", type=float, default=0.15, help="検証用へ回す元定理の割合（既定: 0.15）")
    parser.add_argument("--seed", type=int, default=42, help="乱数シード（既定: 42）")
    parser.add_argument("--no-done", action="store_true", help="done サンプルを含めない")
    parser.add_argument("--dry-run", action="store_true", help="PyTorchを使わずデータ件数と内訳のみ確認する")
    args = parser.parse_args()

    if args.dry_run:
        samples, meta = collect_visual_samples(
            dataset_root=Path(args.dataset_dir),
            mode_filter=args.mode,
            include_done=not args.no_done,
        )
        train_s, val_s = split_by_group(samples, args.val_ratio, args.seed)
        op_counts: dict[str, int] = {}
        for s in samples:
            op_counts[s["op"]] = op_counts.get(s["op"], 0) + 1
        print(
            f"[dry-run] total={len(samples)} (train={len(train_s)}, val={len(val_s)}), "
            f"ops={op_counts}, num_tools={meta['num_tools']}, enums={meta['enum_values']}"
        )
        return

    train(args)


if __name__ == "__main__":
    main()
