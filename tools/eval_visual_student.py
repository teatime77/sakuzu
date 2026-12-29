"""
非言語・純粋視覚AI（通常モード PureClickGeometryNet ＋ 定理適用モード TheoremDetectorNet）の
チェックポイント（best.pt）を使い、Playwright 経由で sakuzu の 512x512 統合画面を純粋クリックのみで
ライブ操作させて証明テストを行う2モード統合推論スクリプト（Phase 3 / Phase 4）。

特徴:
    - 定理名・テキスト・shapeId・ツール番号を一切 AI へ渡さない。
    - 入力は [curr(3ch), goal(3ch)] の 6ch @ 512x512 のみ。
    - 通常モードAI（PureClickGeometryNet）は 128x128 空間クリックヒートマップのみを出力する。
    - 同一盤面での無変化ループや振動を防ぐため、状態ハッシュ単位で空間 NMS 極大ピークを順に試す。
    - 定理適用アイコンをクリックすると定理適用モードAI（TheoremDetectorNet）を起動し、
      任意回転・左右/上下反転対応の OBB 候補群を sakuzu へ渡して通常モード（対応付け）へ復帰する。
    - --headed 指定時は、ブラウザ上に AI の 512x512 統合画面・ヒートマップ・クリック位置・
      検出 OBB・目標画面・ステップログをリアルタイム表示するライブモニターを重ねる。
    - 証明完了は sakuzu 側の自動目標達成判定（goalEvaluation.completed）で終了する。

使い方:
    # Phase 4: 2モード完全自律評価（通常モードAI + 定理検出AI）
    python tools/eval_visual_student.py \
        --drawing public/drawings/01_直線と角/平行線の錯角は等しい.json \
        --checkpoint checkpoints/pure_click/best.pt \
        --detector-checkpoint checkpoints/theorem_detector/best.pt \
        --output eval_runs/two_mode_test1 --headed --speed 1.0
"""

from __future__ import annotations

import argparse
import base64
from concurrent.futures import ProcessPoolExecutor, as_completed
import contextlib
from dataclasses import dataclass, field
import hashlib
import io
import json
import math
from pathlib import Path
import random
import time
from typing import Any
import unicodedata

from train_theorem_detector import build_detector_model_class, decode_theorem_detections
from train_visual_student import build_model_class, load_pure_click_checkpoint


def decode_data_url_png(data_url: str) -> bytes:
    """DataURL形式のPNG画像をバイト列へデコードする。"""
    prefix = "data:image/png;base64,"
    if not data_url.startswith(prefix):
        raise ValueError(f"Unexpected image data URL: {data_url[:32]}")
    return base64.b64decode(data_url[len(prefix):])


def encode_png_data_url(png_bytes: bytes) -> str:
    """PNGバイト列をブラウザ表示用のDataURL文字列へエンコードする。"""
    return "data:image/png;base64," + base64.b64encode(png_bytes).decode("ascii")


def render_or_save_heatmap_overlay(
    png_bytes: bytes,
    heatmap_2d: Any,
    out_path: Path | None,
    click_uv: tuple[float, float] | None = None,
) -> bytes:
    """空間ヒートマップ（0..1）を元の統合画面PNGへ半透明赤色で重ね、選択クリック位置（緑十字）を描く。out_path指定時は保存する。"""
    from PIL import Image, ImageDraw

    base = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
    w, h = base.size

    hm = heatmap_2d.detach().cpu()
    hm = hm - hm.min()
    max_v = float(hm.max().item())
    if max_v > 0:
        hm = hm / max_v

    gh, gw = hm.shape
    alpha_bytes = bytearray(int(min(255, max(0, float(v) * 185.0))) for v in hm.flatten().tolist())
    alpha_img = Image.frombytes("L", (gw, gh), bytes(alpha_bytes)).resize((w, h), Image.BILINEAR)
    red_layer = Image.new("RGBA", (w, h), (239, 68, 68, 0))
    red_layer.putalpha(alpha_img)

    blended = Image.alpha_composite(base, red_layer).convert("RGB")
    if click_uv is not None:
        cx = click_uv[0] * w
        cy = click_uv[1] * h
        draw = ImageDraw.Draw(blended)
        draw.ellipse((cx - 9, cy - 9, cx + 9, cy + 9), outline=(22, 163, 74), width=3)
        draw.line((cx - 14, cy, cx + 14, cy), fill=(22, 163, 74), width=2)
        draw.line((cx, cy - 14, cx, cy + 14), fill=(22, 163, 74), width=2)

    buf = io.BytesIO()
    blended.save(buf, format="PNG")
    out_bytes = buf.getvalue()
    if out_path is not None:
        out_path.write_bytes(out_bytes)
    return out_bytes


def render_or_save_detection_overlay(
    png_bytes: bytes,
    detections: list[dict[str, Any]],
    out_path: Path | None,
) -> bytes:
    """定理適用モードAIが検出した回転矩形（OBB）群を元の統合画面PNGへ重畳描画する。out_path指定時は保存する。"""
    from PIL import Image, ImageDraw

    img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
    w, h = img.size
    draw = ImageDraw.Draw(img)

    palette = [
        (124, 58, 237),  # Top-1: 紫
        (2, 132, 199),   # Top-2: シアン
        (217, 119, 6),   # Top-3: アンバー
        (16, 185, 129),  # Top-4+: エメラルド
    ]

    for rank, det in enumerate(detections[:6]):
        color = palette[min(rank, len(palette) - 1)]
        cx = float(det["cx_norm"]) * w
        cy = float(det["cy_norm"]) * h
        bw = float(det["w_norm"]) * w
        bh = float(det["h_norm"]) * h
        rad = math.radians(float(det["angle_deg"]))
        cos_a = math.cos(rad)
        sin_a = math.sin(rad)

        hw = bw * 0.5
        hh = bh * 0.5
        corners: list[tuple[float, float]] = []
        for lx, ly in ((-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)):
            px = cx + cos_a * lx - sin_a * ly
            py = cy + sin_a * lx + cos_a * ly
            corners.append((px, py))

        draw.polygon(corners, outline=color, width=3 if rank == 0 else 2)
        top_x = cx + sin_a * hh
        top_y = cy - cos_a * hh
        draw.line((cx, cy, top_x, top_y), fill=color, width=2)
        draw.ellipse((cx - 3, cy - 3, cx + 3, cy + 3), fill=color)

        flip_tag = ""
        if det.get("flip_h"):
            flip_tag += "H"
        if det.get("flip_v"):
            flip_tag += "V"
        label = f"#{rank + 1} s={float(det['score']):.2f} a={float(det['angle_deg']):.0f}" + (
            f" {flip_tag}" if flip_tag else ""
        )
        draw.text((max(4, int(cx - hw)), max(4, int(cy - hh) - 12)), label, fill=color)

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    out_bytes = buf.getvalue()
    if out_path is not None:
        out_path.write_bytes(out_bytes)
    return out_bytes


def extract_nms_peaks(
    hm_probs: Any,
    kernel_size: int = 7,
    max_peaks: int = 16,
) -> list[tuple[float, float, float]]:
    """
    2次元確率ヒートマップ (H, W) から空間 NMS（局所最大）で離れた極大ピーク群を確率降順で抽出する。
    kernel_size=7 は 128x128 上で 28x28px 相当となり、隣接する 32x32px ツールアイコンや
    複数の注目図形を別ピークとして分離しつつ同一ピーク内の重複クリックを防ぐ。
    """
    import torch
    import torch.nn.functional as F

    gh, gw = hm_probs.shape
    pad = kernel_size // 2
    pooled = F.max_pool2d(
        hm_probs.unsqueeze(0).unsqueeze(0),
        kernel_size=kernel_size,
        stride=1,
        padding=pad,
    ).squeeze(0).squeeze(0)

    is_peak = (hm_probs == pooled) & (hm_probs > 0)
    coords = torch.nonzero(is_peak, as_tuple=False)  # (N, 2): [gy, gx]
    if coords.numel() == 0:
        flat_idx = int(torch.argmax(hm_probs).item())
        gy = flat_idx // gw
        gx = flat_idx % gw
        return [((gx + 0.5) / gw, (gy + 0.5) / gh, float(hm_probs[gy, gx].item()))]

    vals = hm_probs[coords[:, 0], coords[:, 1]]
    order = torch.argsort(vals, descending=True)[:max_peaks]
    peaks: list[tuple[float, float, float]] = []
    for idx in order.tolist():
        gy = int(coords[idx, 0].item())
        gx = int(coords[idx, 1].item())
        peaks.append(((gx + 0.5) / gw, (gy + 0.5) / gh, float(vals[idx].item())))
    return peaks


def install_headed_monitor(page: Any, theorem_name: str, detector_mode: str) -> None:
    """--headed 実行時に、AIの512x512統合画面・ヒートマップ・検出OBB・目標画面をライブ表示するHUDを注入する。"""
    page.evaluate(
        """({ theoremName, detectorMode }) => {
            const old = document.getElementById("sakuzu-ai-monitor");
            if (old) old.remove();
            const root = document.createElement("div");
            root.id = "sakuzu-ai-monitor";
            Object.assign(root.style, {
                position: "fixed",
                inset: "12px",
                zIndex: "99999",
                background: "rgba(15, 23, 42, 0.94)",
                color: "#f8fafc",
                borderRadius: "12px",
                padding: "14px 18px",
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                boxShadow: "0 16px 40px rgba(0, 0, 0, 0.5)",
                overflow: "auto",
            });
            root.innerHTML = `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid #334155;padding-bottom:8px;">
                    <div style="font-size:15px;font-weight:700;">
                        sakuzu AI Live Monitor — <span id="sakuzu-ai-title"></span>
                        <span style="font-size:12px;color:#94a3b8;margin-left:8px;">(${detectorMode})</span>
                    </div>
                    <div id="sakuzu-ai-status" style="font-size:13px;color:#38bdf8;">Initializing...</div>
                </div>
                <div style="display:flex;gap:16px;justify-content:center;flex-wrap:wrap;align-items:flex-start;">
                    <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
                        <div id="sakuzu-ai-left-caption" style="font-size:12px;color:#cbd5e1;">AI Vision (curr + heatmap + click)</div>
                        <img id="sakuzu-ai-left-img" style="width:512px;height:512px;border:2px solid #475569;border-radius:6px;background:#fff;" />
                    </div>
                    <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
                        <div style="font-size:12px;color:#cbd5e1;">Goal Channel (仮定=青 / 主張=赤)</div>
                        <img id="sakuzu-ai-right-img" style="width:512px;height:512px;border:2px solid #475569;border-radius:6px;background:#000;" />
                    </div>
                </div>
                <div id="sakuzu-ai-log" style="background:#020617;border:1px solid #334155;border-radius:6px;padding:8px 10px;font-size:12px;line-height:1.5;min-height:92px;white-space:pre-wrap;color:#e2e8f0;"></div>
            `;
            document.body.appendChild(root);
            document.getElementById("sakuzu-ai-title").textContent = theoremName;
        }""",
        {"theoremName": theorem_name, "detectorMode": detector_mode},
    )


def update_headed_monitor(
    page: Any,
    left_data_url: str,
    right_data_url: str,
    left_caption: str,
    status_text: str,
    log_lines: list[str],
) -> None:
    """--headed ライブモニターの画像とステータステキストを更新する。"""
    page.evaluate(
        """({ leftUrl, rightUrl, leftCaption, statusText, logText }) => {
            const lImg = document.getElementById("sakuzu-ai-left-img");
            const rImg = document.getElementById("sakuzu-ai-right-img");
            const lCap = document.getElementById("sakuzu-ai-left-caption");
            const st = document.getElementById("sakuzu-ai-status");
            const lg = document.getElementById("sakuzu-ai-log");
            if (lImg && leftUrl) lImg.src = leftUrl;
            if (rImg && rightUrl) rImg.src = rightUrl;
            if (lCap) lCap.textContent = leftCaption;
            if (st) st.textContent = statusText;
            if (lg) lg.textContent = logText;
        }""",
        {
            "leftUrl": left_data_url,
            "rightUrl": right_data_url,
            "leftCaption": left_caption,
            "statusText": status_text,
            "logText": "\n".join(log_lines[-6:]),
        },
    )


def convert_detection_to_candidate(
    det: dict[str, Any],
    main_viewport: dict[str, Any],
    drawings_root: Path,
    frame_size: float = 512.0,
    theorem_json_cache: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    TheoremDetectorNet の正規化画像座標検出結果 (0..1) を、sakuzu の
    submitTheoremCandidates が受け取る作図座標系 AiTheoremCandidate へ変換する。
    """
    vp_cx = float(main_viewport["x"]) + float(main_viewport["width"]) * 0.5
    vp_cy = float(main_viewport["y"]) + float(main_viewport["height"]) * 0.5
    scale = max(1e-6, float(main_viewport["scale"]))

    cx_px = float(det["cx_norm"]) * frame_size
    cy_px = float(det["cy_norm"]) * frame_size
    cx_draw = float(main_viewport["centerX"]) + (cx_px - vp_cx) / scale
    cy_draw = float(main_viewport["centerY"]) - (cy_px - vp_cy) / scale
    w_draw = (float(det["w_norm"]) * frame_size) / scale
    h_draw = (float(det["h_norm"]) * frame_size) / scale

    th_file = str(det["theorem_file"])
    if theorem_json_cache is not None and th_file in theorem_json_cache:
        th_json = theorem_json_cache[th_file]
    else:
        th_path = drawings_root / th_file
        th_json = json.loads(th_path.read_text(encoding="utf-8")) if th_path.exists() else None
        if theorem_json_cache is not None:
            theorem_json_cache[th_file] = th_json

    angle_deg = float(det["angle_deg"])
    return {
        "theoremFile": th_file,
        "theoremJson": th_json,
        "obb": {
            "cx": round(cx_draw, 6),
            "cy": round(cy_draw, 6),
            "w": round(w_draw, 6),
            "h": round(h_draw, 6),
            "angleDeg": angle_deg,
        },
        "angleDeg": angle_deg,
        "flipH": bool(det["flip_h"]),
        "flipV": bool(det["flip_v"]),
        "score": float(det["score"]),
    }


def build_oracle_candidates(drawing_data: dict[str, Any], drawings_root: Path) -> list[dict[str, Any]]:
    """Phase 3 単体評価用に、対象定理JSON内に含まれる定理適用候補をオラクル候補リストとして組み立てる。"""
    seen: set[str] = set()
    cands: list[dict[str, Any]] = []
    start_idx = int(drawing_data.get("theoremStartIndex", 0))
    for op in drawing_data.get("operations", [])[start_idx:]:
        if op.get("op") != "theorem":
            continue
        th_file = str(op.get("theoremFile", ""))
        if not th_file or th_file in seen:
            continue
        seen.add(th_file)
        th_path = drawings_root / th_file
        th_json = json.loads(th_path.read_text(encoding="utf-8")) if th_path.exists() else None
        cands.append({
            "theoremFile": th_file,
            "theoremJson": th_json,
            "score": 0.95 - 0.02 * len(cands),
            "angleDeg": 0.0,
            "flipH": False,
            "flipV": False,
        })
    return cands


def extract_chapter_index(rel_path: str) -> int | None:
    """相対パス先頭の章番号（例: '01_直線と角/...' -> 1）を取得する。"""
    head = rel_path.replace("\\", "/").split("/", 1)[0]
    digits = ""
    for ch in head:
        if ch.isdigit():
            digits += ch
        else:
            break
    return int(digits) if digits else None


def is_allowed_theorem_candidate(cand_rel: str, target_rel: str) -> bool:
    """
    循環証明を防ぐため、証明対象自身およびより後の章に属する定理候補を除外する。
    """
    cand_norm = cand_rel.replace("\\", "/")
    target_norm = target_rel.replace("\\", "/")
    if cand_norm == target_norm or Path(cand_norm).stem == Path(target_norm).stem:
        return False
    cand_ch = extract_chapter_index(cand_norm)
    target_ch = extract_chapter_index(target_norm)
    if cand_ch is not None and target_ch is not None and cand_ch > target_ch:
        return False
    return True


def strip_theorem_json(candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """リプレイ保存・キャッシュ済み再送信向けに theoremJson を省いた軽量候補リストを返す。"""
    slim: list[dict[str, Any]] = []
    for c in candidates:
        item = {k: v for k, v in c.items() if k != "theoremJson"}
        slim.append(item)
    return slim


def score_beam_node(
    goal_satisfied: int,
    goal_total: int,
    cum_log_prob: float,
    step_count: int,
    new_relations: int,
    new_shapes: int,
    theorem_applied_count: int,
    miss_count: int,
    value_pred: float | None = None,
    value_weight: float = 2.0,
    matching_bonus: float = 0.0,
) -> float:
    """
    Phase 5B-1 / 5B-2 ビーム探索用のノード総合スコアを計算する。
    Value Head の予測値 value_pred ∈ [0, 1] がある場合は value_weight 倍で加算する。
    theorem_matching 進行中の枝には matching_bonus を加えて途中脱落を防ぐ。
    """
    goal_ratio = (goal_satisfied / goal_total) if goal_total > 0 else 0.0
    avg_log_prob = cum_log_prob / max(1, step_count)
    rel_bonus = min(6, max(0, new_relations)) * 0.25
    shape_bonus = min(8, max(0, new_shapes)) * 0.08
    th_bonus = min(4, max(0, theorem_applied_count)) * 0.60
    val_bonus = (float(value_weight) * float(value_pred)) if (value_pred is not None and value_weight > 0.0) else 0.0
    return (
        6.0 * goal_ratio
        + 1.0 * avg_log_prob
        + rel_bonus
        + shape_bonus
        + th_bonus
        + val_bonus
        + float(matching_bonus)
        - 0.35 * miss_count
    )


def compute_matching_progress_bonus(mode: str, trace: list[dict[str, Any]]) -> float:
    """
    theorem_matching モード進行中の対応付けステップに進行ボーナスを与える。
    結合矛盾・仮定未成立で停滞している枝にはボーナスを与えない。
    """
    if mode != "theorem_matching" or not trace:
        return 0.0
    bonus = 0.22
    for entry in reversed(trace):
        ak = str(entry.get("action_kind") or "")
        if ak in ("theorem_match_none", "theorem_hypothesis_failed"):
            return -0.25
        if ak == "theorem_pair_added":
            bonus += 0.22
        elif ak == "theorem_select_source":
            bonus += 0.10
        elif ak in ("auto_theorem_detect", "enter_theorem_detect", "theorem_icon"):
            break
        elif str(entry.get("mode") or "") != "theorem_matching":
            break
    return min(0.85, bonus)


@dataclass
class BeamNode:
    """Top-K NMS ピーク分岐ビーム探索（Phase 5B-1 / 5B-2）の探索状態ノードを表す。"""

    actions: list[dict[str, Any]]
    trace: list[dict[str, Any]]
    curr_bytes: bytes
    goal_bytes: bytes
    curr_hash: str
    mode: str
    cap_meta: dict[str, Any]
    goal_evaluation: dict[str, Any] | None
    shape_count: int
    relation_count: int
    statement_count: int
    cum_log_prob: float = 0.0
    miss_count: int = 0
    theorem_applied_count: int = 0
    value_pred: float | None = None
    score: float = 0.0
    last_action_kind: str | None = None
    exhausted_auto_detect_boards: set[str] = field(default_factory=set)


@dataclass
class MctsNode:
    """Policy + Value Head を用いた MCTS（PUCT, Phase 5B-2）の探索木ノードを表す。"""

    actions: list[dict[str, Any]]
    trace: list[dict[str, Any]]
    curr_bytes: bytes
    goal_bytes: bytes
    curr_hash: str
    mode: str
    cap_meta: dict[str, Any]
    goal_evaluation: dict[str, Any] | None
    shape_count: int
    relation_count: int
    statement_count: int
    depth: int = 0
    parent: MctsNode | None = None
    prior: float = 1.0
    visits: int = 0
    value_sum: float = 0.0
    value_pred: float | None = None
    leaf_value: float = 0.0
    last_action_kind: str | None = None
    exhausted_auto_detect_boards: set[str] = field(default_factory=set)
    pending_actions: list[dict[str, Any]] | None = None
    children: list[MctsNode] = field(default_factory=list)
    terminal: bool = False
    action_meta: dict[str, Any] = field(default_factory=dict)
    theorem_event_index: int | None = None


def collect_drawing_entries(
    target_paths: list[Path],
    theorem_filter: str | None = None,
) -> list[tuple[Path, Path, str]]:
    """
    1 つ以上の JSON ファイルまたはディレクトリから
    (drawing_path, input_root, rel_posix) の一覧を収集する。
    複数指定時は build_backplay_traces.py と同様に各入力ルート名を先頭ネームスペースとして付与する。
    """
    use_namespace = len(target_paths) >= 2
    used_namespaces: set[str] = set()
    entries: list[tuple[Path, Path, str]] = []
    kw = theorem_filter.replace("\\", "/") if theorem_filter else None

    for idx, target_path in enumerate(target_paths):
        if target_path.is_file():
            root = target_path.parent
            raw_files = [target_path]
            base_ns = target_path.parent.name or f"input_{idx}"
        elif target_path.exists():
            root = target_path
            raw_files = sorted(target_path.rglob("*.json"))
            base_ns = target_path.name or f"input_{idx}"
        else:
            raise SystemExit(f"対象のファイルまたはディレクトリが見つかりません: {target_path}")

        ns = base_ns
        if use_namespace:
            while ns in used_namespaces:
                ns = f"{base_ns}_{idx}"
            used_namespaces.add(ns)

        for jf in raw_files:
            sub_rel = jf.relative_to(root).as_posix()
            rel_posix = f"{ns}/{sub_rel}" if use_namespace else sub_rel
            if kw and (kw not in rel_posix and kw not in sub_rel and kw not in jf.stem):
                continue
            entries.append((jf, root, rel_posix))

    if not entries:
        joined = ", ".join(str(p) for p in target_paths)
        raise SystemExit(f"評価対象の定理JSONが見つかりません: {joined}")
    return entries


def collect_drawing_files(target_path: Path, theorem_filter: str | None = None) -> tuple[Path, list[Path]]:
    """単一JSONファイルまたはディレクトリから評価対象の定理JSON一覧を収集する。"""
    entries = collect_drawing_entries([target_path], theorem_filter)
    return entries[0][1], [e[0] for e in entries]


def _norm_nfc(text: str) -> str:
    """パスやファイル名の比較用に Unicode NFC 正規化＋スラッシュ統一を行う。"""
    return unicodedata.normalize("NFC", text.replace("\\", "/").strip("/"))


def load_backplay_plan(plan_path: Path | None) -> dict[str, dict[str, Any]]:
    """
    問題別の Backplay 設定（remaining_clicks / 任意の max_steps）を記述した JSON を読み込む。
    以下の 2 形式に対応する:
      1. {"relative/path.json": 3, "外心の存在": {"remaining_clicks": 2, "max_steps": 8}}
      2. {"entries": [{"relative_path": "...", "remaining_clicks": 3, "max_steps": 8}, ...]}
    """
    if plan_path is None:
        return {}
    if not plan_path.exists():
        raise SystemExit(f"Backplay 計画ファイルが見つかりません: {plan_path}")
    raw = json.loads(plan_path.read_text(encoding="utf-8"))
    plan: dict[str, dict[str, Any]] = {}

    def register_item(key: str, val: Any) -> None:
        norm_key = _norm_nfc(key)
        if isinstance(val, int):
            plan[norm_key] = {"remaining_clicks": int(val)}
        elif isinstance(val, dict) and "remaining_clicks" in val:
            entry: dict[str, Any] = {"remaining_clicks": int(val["remaining_clicks"])}
            if val.get("max_steps") is not None:
                entry["max_steps"] = int(val["max_steps"])
            if val.get("max_expansions") is not None:
                entry["max_expansions"] = int(val["max_expansions"])
            plan[norm_key] = entry

    if isinstance(raw, dict) and isinstance(raw.get("entries"), list):
        for item in raw["entries"]:
            if not isinstance(item, dict):
                continue
            key = str(item.get("relative_path") or item.get("theorem") or item.get("problem_id") or "")
            if key:
                register_item(key, item)
    elif isinstance(raw, dict):
        for k, v in raw.items():
            register_item(str(k), v)
    return plan


def load_backplay_index(trace_dir: Path | None) -> dict[str, Any]:
    """
    trace_dir 配下の traces_index.json および実際の trace.json ファイル一覧を
    Unicode NFC 正規化キーで索引化して返す（Google Drive 経由の NFD 濁点揺れ対策）。
    """
    if trace_dir is None or not trace_dir.exists():
        return {}
    data: dict[str, Any] = {}
    idx_path = trace_dir / "traces_index.json"
    if idx_path.exists():
        try:
            data = json.loads(idx_path.read_text(encoding="utf-8"))
        except Exception:
            data = {}

    # 実ディスク上の trace.json をスキャンし、NFC 正規化した相対パス・stem から実パスを引けるようにする
    fs_by_rel_no_ext: dict[str, Path] = {}
    fs_by_stem: dict[str, Path] = {}
    for tf in sorted(trace_dir.rglob("trace.json")):
        rel_dir_nfc = _norm_nfc(tf.parent.relative_to(trace_dir).as_posix())
        fs_by_rel_no_ext[rel_dir_nfc] = tf
        stem_nfc = _norm_nfc(tf.parent.name)
        if stem_nfc not in fs_by_stem:
            fs_by_stem[stem_nfc] = tf

    data["_fs_by_rel_no_ext"] = fs_by_rel_no_ext
    data["_fs_by_stem"] = fs_by_stem
    return data


def find_backplay_trace_file(
    drawing_path: Path,
    input_root: Path,
    trace_dir: Path,
    trace_index: dict[str, Any],
) -> Path | None:
    """評価対象 drawing_path に対応する Backplay trace.json のパスを解決する（NFC/NFD 両対応）。"""
    rel_posix = drawing_path.relative_to(input_root).as_posix()
    direct_candidates = [
        trace_dir / Path(rel_posix).parent / drawing_path.stem / "trace.json",
        trace_dir / input_root.name / Path(rel_posix).parent / drawing_path.stem / "trace.json",
    ]
    for cand in direct_candidates:
        if cand.exists():
            return cand

    # 実ファイルスキャン結果から NFC 正規化キーで照合（Google Drive の NFD 濁点パスを完全解決）
    rel_no_ext_nfc = _norm_nfc((Path(rel_posix).parent / drawing_path.stem).as_posix())
    ns_rel_no_ext_nfc = _norm_nfc((Path(input_root.name) / Path(rel_posix).parent / drawing_path.stem).as_posix())
    stem_nfc = _norm_nfc(drawing_path.stem)

    fs_by_rel = trace_index.get("_fs_by_rel_no_ext") or {}
    for key in (rel_no_ext_nfc, ns_rel_no_ext_nfc):
        cand = fs_by_rel.get(key)
        if isinstance(cand, Path) and cand.exists():
            return cand

    fs_by_stem = trace_index.get("_fs_by_stem") or {}
    cand = fs_by_stem.get(stem_nfc)
    if isinstance(cand, Path) and cand.exists():
        return cand

    by_rel = trace_index.get("by_relative_path") or {}
    by_rel_nfc = {_norm_nfc(str(k)): str(v) for k, v in by_rel.items()}
    for key in (_norm_nfc(rel_posix), _norm_nfc(f"{input_root.name}/{rel_posix}")):
        rel_trace = by_rel_nfc.get(key)
        if rel_trace:
            cand_p = trace_dir / rel_trace
            if cand_p.exists():
                return cand_p

    by_stem = trace_index.get("by_stem") or {}
    by_stem_nfc = {_norm_nfc(str(k)): str(v) for k, v in by_stem.items()}
    rel_trace = by_stem_nfc.get(stem_nfc)
    if rel_trace:
        cand_p = trace_dir / rel_trace
        if cand_p.exists():
            return cand_p
    return None


def hydrate_backplay_actions(
    actions: list[dict[str, Any]],
    drawings_root: Path,
    theorem_json_cache: dict[str, Any],
) -> list[dict[str, Any]]:
    """submit_candidates に theoremJson を補完したリプレイ行動列を返す。"""
    hydrated: list[dict[str, Any]] = []
    for act in actions:
        if act.get("kind") != "submit_candidates":
            hydrated.append(act)
            continue
        new_cands: list[dict[str, Any]] = []
        for cand in act.get("candidates") or []:
            c_copy = dict(cand)
            th_file = str(c_copy.get("theoremFile", ""))
            if c_copy.get("theoremJson") is None and th_file:
                if th_file not in theorem_json_cache:
                    th_path = drawings_root / th_file
                    theorem_json_cache[th_file] = (
                        json.loads(th_path.read_text(encoding="utf-8"))
                        if th_path.exists()
                        else None
                    )
                c_copy["theoremJson"] = theorem_json_cache[th_file]
            new_cands.append(c_copy)
        new_act = dict(act)
        new_act["candidates"] = new_cands
        hydrated.append(new_act)
    return hydrated


def resolve_backplay_setup(
    drawing_path: Path,
    input_root: Path,
    *,
    trace_dir: Path | None,
    trace_index: dict[str, Any],
    default_remaining_clicks: int | None,
    plan_map: dict[str, dict[str, Any]],
    drawings_root: Path,
    theorem_json_cache: dict[str, Any],
    default_max_steps: int,
    auto_max_steps: bool,
    default_max_expansions: int = 120,
) -> dict[str, Any] | None:
    """
    Step AZ-1: 対象問題に対する Backplay 開始局面設定（prefix 行動列・開始クリック位置・最大手数）を解決する。
    Backplay 未指定または対象外の場合は None を返す。
    """
    if trace_dir is None:
        return None
    rel_posix = drawing_path.relative_to(input_root).as_posix()
    plan_entry = (
        plan_map.get(_norm_nfc(rel_posix))
        or plan_map.get(_norm_nfc(f"{input_root.name}/{rel_posix}"))
        or plan_map.get(_norm_nfc(drawing_path.stem))
    )
    req_remaining = (
        int(plan_entry["remaining_clicks"])
        if plan_entry is not None
        else (int(default_remaining_clicks) if default_remaining_clicks is not None else None)
    )
    if req_remaining is None:
        return None

    trace_file = find_backplay_trace_file(drawing_path, input_root, trace_dir, trace_index)
    if trace_file is None:
        raise FileNotFoundError(
            f"Backplay trace.json が見つかりません: drawing={rel_posix}, trace_dir={trace_dir}"
        )

    trace_data = json.loads(trace_file.read_text(encoding="utf-8"))
    total_clicks = int(trace_data.get("total_clicks", 0))
    replay_actions: list[dict[str, Any]] = list(trace_data.get("replay_actions") or [])
    step_end_indices: list[int] = [int(x) for x in (trace_data.get("step_action_end_indices") or [])]
    if total_clicks <= 0 or len(step_end_indices) < total_clicks:
        raise ValueError(
            f"Backplay trace.json が無効です (status={trace_data.get('status')}, total_clicks={total_clicks}): {trace_file}"
        )

    clamped_remaining = max(1, min(total_clicks, req_remaining))
    start_click_idx = total_clicks - clamped_remaining
    if start_click_idx <= 0:
        prefix_actions_slim: list[dict[str, Any]] = []
    else:
        prefix_end = step_end_indices[start_click_idx - 1]
        prefix_actions_slim = replay_actions[:prefix_end]
    prefix_actions_ipc = hydrate_backplay_actions(prefix_actions_slim, drawings_root, theorem_json_cache)

    if plan_entry is not None and plan_entry.get("max_steps") is not None:
        effective_max_steps = max(1, int(plan_entry["max_steps"]))
    elif auto_max_steps:
        effective_max_steps = min(
            int(default_max_steps),
            max(clamped_remaining + 4, int(math.ceil(clamped_remaining * 1.5))),
        )
    else:
        effective_max_steps = int(default_max_steps)

    if plan_entry is not None and plan_entry.get("max_expansions") is not None:
        effective_max_expansions = max(1, int(plan_entry["max_expansions"]))
    elif auto_max_steps:
        effective_max_expansions = min(
            int(default_max_expansions),
            max(24, clamped_remaining * 16),
        )
    else:
        effective_max_expansions = int(default_max_expansions)

    return {
        "prefix_actions_slim": prefix_actions_slim,
        "prefix_actions_ipc": prefix_actions_ipc,
        "effective_max_steps": effective_max_steps,
        "effective_max_expansions": effective_max_expansions,
        "meta": {
            "trace_file": str(trace_file),
            "trace_valid": bool(trace_data.get("valid", False)),
            "total_clicks": total_clicks,
            "requested_remaining_clicks": req_remaining,
            "remaining_clicks": clamped_remaining,
            "start_click_idx": start_click_idx,
            "prefix_action_count": len(prefix_actions_slim),
            "effective_max_steps": effective_max_steps,
            "effective_max_expansions": effective_max_expansions,
        },
    }


def compute_rollout_reward(
    *,
    proved: bool,
    steps: int,
    max_steps: int,
    initial_goal_ratio: float,
    final_goal_ratio: float,
    bad_event_count: int,
    step_penalty: float = 0.08,
) -> dict[str, float]:
    """
    Phase 5C-2 報酬設計（報酬ハック防止型）に基づき1ロールアウトの報酬内訳と合計を算出する。
    - 主報酬（証明完了）: +10.0
    - 最短化ボーナス（完了時のみ）: +2.0 * (1 - steps / max_steps)
    - ポテンシャル型中間報酬: +3.0 * Δ(satisfied / total)（テレスコーピング和のため往復ループで稼げない）
    - ペナルティ: -step_penalty * bad_event_count（miss / 無変化 / キャンセル）
    """
    main_r = 10.0 if proved else 0.0
    speed_bonus = (2.0 * max(0.0, 1.0 - float(steps) / float(max(1, max_steps)))) if proved else 0.0
    potential_r = 3.0 * (float(final_goal_ratio) - float(initial_goal_ratio))
    penalty_r = -abs(float(step_penalty)) * float(bad_event_count)
    total_r = main_r + speed_bonus + potential_r + penalty_r
    return {
        "total": round(total_r, 5),
        "main": round(main_r, 5),
        "speed_bonus": round(speed_bonus, 5),
        "potential": round(potential_r, 5),
        "penalty": round(penalty_r, 5),
    }


def _run_eval_worker(payload: dict[str, Any]) -> dict[str, Any]:
    """並列評価・並列ロールアウト用ワーカープロセス。"""
    args_dict: dict[str, Any] = payload["args"]
    worker_id = int(payload["worker_id"])
    indexed_entries: list[tuple[int, str, str, str]] = payload["indexed_entries"]
    worker_args = argparse.Namespace(**args_dict)
    worker_args.workers = 1
    worker_args.headed = False
    res = run_eval(
        worker_args,
        _worker_indexed_entries=[(idx, Path(p), Path(r), rel) for idx, p, r, rel in indexed_entries],
        _worker_id=worker_id,
    )
    return res or {"rows": [], "rollout_groups": [], "meta": {}}


def run_eval(
    args: argparse.Namespace,
    *,
    _worker_indexed_entries: list[tuple[int, Path, Path, str]] | None = None,
    _worker_id: int | None = None,
) -> dict[str, Any] | None:
    """学習済み PureClickGeometryNet（＋任意で TheoremDetectorNet）を読み込み、単一定理または全定理一括のライブ証明テスト／GRPOロールアウト収集を実行する。"""
    is_worker = _worker_indexed_entries is not None
    raw_drawing_arg = args.drawing
    drawing_targets = (
        [Path(p) for p in raw_drawing_arg]
        if isinstance(raw_drawing_arg, list)
        else [Path(raw_drawing_arg)]
    )
    multi_root = len(drawing_targets) >= 2

    if not is_worker:
        drawing_entries = collect_drawing_entries(drawing_targets, args.theorem)
        if getattr(args, "backplay_plan", None):
            top_plan = load_backplay_plan(Path(args.backplay_plan))
            if top_plan:
                filtered_entries = [
                    (jf, root, rel_posix) for (jf, root, rel_posix) in drawing_entries
                    if _norm_nfc(rel_posix) in top_plan
                    or _norm_nfc(jf.relative_to(root).as_posix()) in top_plan
                    or _norm_nfc(f"{root.name}/{jf.relative_to(root).as_posix()}") in top_plan
                    or _norm_nfc(jf.stem) in top_plan
                ]
                if filtered_entries:
                    drawing_entries = filtered_entries
        is_batch = len(drawing_entries) > 1 or any(tp.is_dir() for tp in drawing_targets)
        req_workers = max(1, int(getattr(args, "workers", 1)))
        effective_workers = 1 if args.headed else min(req_workers, len(drawing_entries))

        if effective_workers > 1:
            batch_t0 = time.perf_counter()
            raw_search_mode = str(getattr(args, "search_mode", "auto"))
            if raw_search_mode == "auto":
                resolved_search_mode = "beam" if int(args.beam_width) > 1 else "greedy"
            else:
                resolved_search_mode = raw_search_mode

            print(
                f"[eval_visual_student] Parallel {resolved_search_mode}: "
                f"{len(drawing_entries)} drawings across {effective_workers} workers...",
                flush=True,
            )
            chunks: list[list[tuple[int, str, str, str]]] = [[] for _ in range(effective_workers)]
            for idx, (jf, root, rel_posix) in enumerate(drawing_entries):
                chunks[idx % effective_workers].append((idx, str(jf), str(root), rel_posix))

            out_root = Path(args.output)
            out_root.mkdir(parents=True, exist_ok=True)
            args_dict = dict(vars(args))
            payloads = [
                {
                    "worker_id": w_id,
                    "args": args_dict,
                    "indexed_entries": chunk,
                }
                for w_id, chunk in enumerate(chunks)
                if chunk
            ]

            indexed_rows: list[tuple[int, dict[str, Any]]] = []
            indexed_rollouts: list[tuple[int, dict[str, Any]]] = []
            worker_meta: dict[str, Any] = {}
            with ProcessPoolExecutor(max_workers=len(payloads)) as pool:
                futures = [pool.submit(_run_eval_worker, pl) for pl in payloads]
                for fut in as_completed(futures):
                    w_res = fut.result()
                    if not worker_meta and w_res.get("meta"):
                        worker_meta = dict(w_res["meta"])
                    indexed_rows.extend(w_res.get("rows", []))
                    indexed_rollouts.extend(w_res.get("rollout_groups", []))

            indexed_rows.sort(key=lambda pair: pair[0])
            batch_rows = [r for _, r in indexed_rows]
            batch_elapsed = time.perf_counter() - batch_t0
            proved_cnt = sum(1 for r in batch_rows if r["proved"])
            batch_summary = {
                "total": len(batch_rows),
                "proved_count": proved_cnt,
                "proved_rate": round(proved_cnt / max(1, len(batch_rows)), 4),
                "elapsed_sec": round(batch_elapsed, 2),
                "workers": effective_workers,
                "detector_mode": worker_meta.get("detector_mode", "none"),
                "auto_theorem_detect": bool(args.auto_theorem_detect),
                "auto_detect_threshold": float(args.auto_detect_threshold),
                "search_mode": resolved_search_mode,
                "use_value_head": bool(worker_meta.get("use_value_head", False)),
                "value_weight": float(args.value_weight),
                "mcts_c_puct": float(args.mcts_c_puct),
                "mcts_theorem_top_m": int(getattr(args, "mcts_theorem_top_m", 3)),
                "mcts_policy_temperature": float(getattr(args, "mcts_policy_temperature", 1.0)),
                "mcts_time_limit_sec": float(getattr(args, "mcts_time_limit_sec", 0.0)),
                "beam_width": int(args.beam_width),
                "branch_k": int(args.branch_k),
                "max_expansions": int(args.max_expansions),
                "checkpoint": str(args.checkpoint),
                "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
                "backplay_trace_dir": str(args.backplay_trace_dir) if getattr(args, "backplay_trace_dir", None) else None,
                "remaining_clicks": getattr(args, "remaining_clicks", None),
                "backplay_plan": str(args.backplay_plan) if getattr(args, "backplay_plan", None) else None,
                "backplay_auto_max_steps": bool(getattr(args, "backplay_auto_max_steps", False)),
                "results": batch_rows,
            }
            summary_path = out_root / "summary.json"
            summary_path.write_text(
                json.dumps(batch_summary, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            if indexed_rollouts:
                indexed_rollouts.sort(key=lambda pair: pair[0])
                groups = [g for _, g in indexed_rollouts]
                total_rollouts = sum(int(g.get("group_size", 0)) for g in groups)
                proved_rollouts = sum(int(g.get("proved_rollouts", 0)) for g in groups)
                rollout_index = {
                    "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    "checkpoint": str(args.checkpoint),
                    "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
                    "group_count": len(groups),
                    "total_rollouts": total_rollouts,
                    "proved_rollouts": proved_rollouts,
                    "rollout_group_size": int(args.rollout_group_size),
                    "rollout_temperature": float(args.rollout_temperature),
                    "rollout_top_k": int(args.rollout_top_k),
                    "elapsed_sec": round(batch_elapsed, 2),
                    "groups": groups,
                }
                (out_root / "rollouts_index.json").write_text(
                    json.dumps(rollout_index, ensure_ascii=False, indent=2),
                    encoding="utf-8",
                )
            print(
                f"\nBatch complete ({effective_workers} workers): Proved {proved_cnt} / {len(batch_rows)} "
                f"({batch_summary['proved_rate'] * 100:.1f}%) in {batch_elapsed:.1f}s -> {summary_path}",
                flush=True,
            )
            return None
        indexed_entries = [(i, jf, root, rel_posix) for i, (jf, root, rel_posix) in enumerate(drawing_entries)]
    else:
        assert _worker_indexed_entries is not None
        indexed_entries = _worker_indexed_entries
        is_batch = True

    drawing_meta_map: dict[Path, tuple[Path, str]] = {
        jf: (root, rel_posix) for (_i, jf, root, rel_posix) in indexed_entries
    }
    indexed_files = [(orig_i, jf) for (orig_i, jf, _root, _rel) in indexed_entries]
    drawing_files = [jf for _, jf in indexed_files]

    def get_drawing_meta(dp: Path) -> tuple[Path, str]:
        meta = drawing_meta_map.get(dp)
        if meta is not None:
            return meta
        return dp.parent, dp.name

    def resolve_problem_out_dir(dp: Path, rel_posix: str) -> Path:
        if multi_root:
            return out_root / Path(rel_posix).with_suffix("")
        return out_root / dp.stem

    import torch
    from PIL import Image
    from playwright.sync_api import sync_playwright

    save_images = not bool(args.no_save_images)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    ckpt = torch.load(args.checkpoint, map_location=device, weights_only=False)
    img_size = int(ckpt["img_size"])
    hm_size = int(ckpt["hm_size"])
    base_ch = int(ckpt.get("base_ch", 32))

    PureClickGeometryNet = build_model_class()
    model = PureClickGeometryNet(base_ch=base_ch).to(device)
    load_info = load_pure_click_checkpoint(model, ckpt, strict_policy=True)
    has_trained_value_head = bool(load_info["has_value_head"])
    use_value_head = bool(has_trained_value_head and float(args.value_weight) > 0.0)
    model.eval()
    print(
        f"Loaded PureClickGeometryNet ({args.checkpoint}): "
        f"value_head={'enabled' if use_value_head else ('disabled_by_weight' if has_trained_value_head else 'legacy_policy_only')} "
        f"(weight={float(args.value_weight):.2f})",
        flush=True,
    )

    # Phase 4: 定理適用モードAI（TheoremDetectorNet）の読み込み
    detector_model: Any = None
    det_theorem_files: list[str] = []
    det_img_size = img_size
    if args.detector_checkpoint:
        det_ckpt = torch.load(args.detector_checkpoint, map_location=device, weights_only=False)
        det_theorem_files = [str(f) for f in det_ckpt["theorem_files"]]
        det_img_size = int(det_ckpt.get("img_size", 512))
        det_base_ch = int(det_ckpt.get("base_ch", 32))
        TheoremDetectorNet = build_detector_model_class()
        detector_model = TheoremDetectorNet(
            num_classes=len(det_theorem_files),
            base_ch=det_base_ch,
        ).to(device)
        detector_model.load_state_dict(det_ckpt["model_state"])
        detector_model.eval()

    detector_mode = (
        "detector" if detector_model is not None
        else ("oracle" if args.oracle_theorem_detect else "none")
    )

    def png_to_tensor(png_bytes: bytes, target_size: int) -> torch.Tensor:
        img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
        if img.size != (target_size, target_size):
            img = img.resize((target_size, target_size), Image.BILINEAR)
        data = torch.frombuffer(bytearray(img.tobytes()), dtype=torch.uint8)
        return data.view(target_size, target_size, 3).permute(2, 0, 1).float() / 255.0

    def infer_ctx() -> Any:
        """CUDA 利用時は FP16 autocast を有効化して推論時の VRAM 消費を抑える。"""
        if device.type == "cuda":
            return torch.amp.autocast("cuda", dtype=torch.float16)
        return contextlib.nullcontext()

    def evaluate_values_batch(
        pairs_bytes: list[tuple[bytes, bytes]],
        batch_limit: int = 4,
    ) -> list[float]:
        """複数の (curr_png, goal_png) ペアに対して Value Head 予測値 V ∈ [0, 1] を省メモリバッチ推論する。"""
        if not pairs_bytes:
            return []
        vals: list[float] = []
        for start in range(0, len(pairs_bytes), batch_limit):
            chunk = pairs_bytes[start : start + batch_limit]
            tensors = [
                torch.cat(
                    [png_to_tensor(cb, img_size), png_to_tensor(gb, img_size)],
                    dim=0,
                )
                for cb, gb in chunk
            ]
            batch_t = torch.stack(tensors, dim=0).to(device)
            with torch.inference_mode(), infer_ctx():
                v_logits = model.forward_value(batch_t).float()
                v_probs = torch.sigmoid(v_logits).cpu().tolist()
            del batch_t, v_logits
            vals.extend(float(v) for v in v_probs)
        return vals

    drawings_root = Path(args.drawings_root)
    out_root = Path(args.output)
    out_root.mkdir(parents=True, exist_ok=True)
    theorem_json_cache: dict[str, Any] = {}
    backplay_trace_dir = Path(args.backplay_trace_dir) if getattr(args, "backplay_trace_dir", None) else None
    backplay_plan_map = (
        load_backplay_plan(Path(args.backplay_plan))
        if getattr(args, "backplay_plan", None)
        else {}
    )
    backplay_index = load_backplay_index(backplay_trace_dir)
    backplay_default_remaining = getattr(args, "remaining_clicks", None)
    backplay_auto_max_steps = bool(getattr(args, "backplay_auto_max_steps", False))
    step_delay_ms = (600.0 / args.speed) if (args.headed and args.speed > 0) else 0.0

    def eval_one(page: Any, drawing_path: Path, idx: int, total: int) -> dict[str, Any]:
        drawing_data = json.loads(drawing_path.read_text(encoding="utf-8"))
        cur_input_root, rel_posix = get_drawing_meta(drawing_path)
        backplay = resolve_backplay_setup(
            drawing_path,
            cur_input_root,
            trace_dir=backplay_trace_dir,
            trace_index=backplay_index,
            default_remaining_clicks=backplay_default_remaining,
            plan_map=backplay_plan_map,
            drawings_root=drawings_root,
            theorem_json_cache=theorem_json_cache,
            default_max_steps=int(args.max_steps),
            auto_max_steps=backplay_auto_max_steps,
            default_max_expansions=int(args.max_expansions),
        )
        effective_max_steps = backplay["effective_max_steps"] if backplay is not None else int(args.max_steps)
        effective_max_expansions = backplay["effective_max_expansions"] if backplay is not None else int(args.max_expansions)
        try:
            target_rel_from_drawings = drawing_path.resolve().relative_to(drawings_root.resolve()).as_posix()
        except ValueError:
            target_rel_from_drawings = rel_posix
        oracle_candidates = build_oracle_candidates(drawing_data, drawings_root) if args.oracle_theorem_detect else []
        out_dir = resolve_problem_out_dir(drawing_path, rel_posix)
        out_dir.mkdir(parents=True, exist_ok=True)
        images_dir = out_dir / "images"
        if save_images:
            images_dir.mkdir(parents=True, exist_ok=True)

        if args.headed:
            bp_label = f" [BP n={backplay['meta']['remaining_clicks']}]" if backplay is not None else ""
            install_headed_monitor(page, f"[{idx + 1}/{total}] {drawing_path.stem}{bp_label}", detector_mode)

        page.evaluate("() => window.__sakuzuAutomation.reset()")
        init_res = page.evaluate(
            "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
            drawing_data,
        )
        initial_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        goal_eval = init_res["goalEvaluation"]
        greedy_actions: list[dict[str, Any]] = []
        if backplay is not None and backplay["prefix_actions_ipc"]:
            bp_rep = page.evaluate(
                "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                backplay["prefix_actions_ipc"],
            )
            initial_state = bp_rep["stateSummary"]
            goal_eval = bp_rep["goalEvaluation"]
            greedy_actions = list(backplay["prefix_actions_slim"])
        trace: list[dict[str, Any]] = []
        monitor_logs: list[str] = []
        stop_reason = "max_steps"
        # 同一画面ハッシュごとに試行済みNMSピーク順位を保持し、無変化ループ・2手振動を自動で脱出する
        tried_rank_by_state: dict[str, int] = {}
        # 直近クリック格子座標（128x128基準）を記録し、重複図形生成による1手/2手反復サイクルを検知する
        recent_click_cells: list[tuple[int, int]] = []
        last_action_kind: str | None = None
        # 自動定理検出で未却下候補が尽きた盤面キー（shapeCount:relationCount）を記録する
        exhausted_auto_detect_boards: set[str] = set()
        t0 = time.perf_counter()

        # 2モード自律推論ループ（通常モード: PureClickGeometryNet / 定理適用モード: TheoremDetectorNet）
        for step_i in range(effective_max_steps):
            cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
            curr_bytes = decode_data_url_png(cap["currDataUrl"])
            goal_bytes = decode_data_url_png(cap["goalDataUrl"])
            curr_hash = hashlib.sha256(curr_bytes).hexdigest()
            if save_images:
                (images_dir / f"curr_{step_i:04d}.png").write_bytes(curr_bytes)
                if step_i == 0:
                    (images_dir / "goal_0000.png").write_bytes(goal_bytes)

            img_pair = torch.cat(
                [png_to_tensor(curr_bytes, img_size), png_to_tensor(goal_bytes, img_size)],
                dim=0,
            ).unsqueeze(0).to(device)

            # オプション: 盤面変化直後かつ途中操作なしの通常モード時に sakuzu 側が自動で定理検出AIを走らせる
            # ツール選択直後はAIがそのツールを使おうとしているため割り込まない
            if (
                args.auto_theorem_detect
                and detector_model is not None
                and cap["mode"] == "normal"
                and last_action_kind not in ("tool_select", "enter_enum_select", "enum_select")
            ):
                board_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
                board_key = f"{board_state['shapeCount']}:{board_state['relationCount']}"
                progress_info = (cap.get("render") or {}).get("progress") or {}
                completed_slots = int(progress_info.get("completedSlots", 0))
                if (
                    completed_slots == 0
                    and not cap.get("theoremDetectDisabled", False)
                    and board_key not in exhausted_auto_detect_boards
                ):
                    det_pair = (
                        img_pair
                        if det_img_size == img_size
                        else torch.cat(
                            [png_to_tensor(curr_bytes, det_img_size), png_to_tensor(goal_bytes, det_img_size)],
                            dim=0,
                        ).unsqueeze(0).to(device)
                    )
                    with torch.inference_mode(), infer_ctx():
                        det_out = {k: v.float() for k, v in detector_model(det_pair).items()}
                    auto_detections = [
                        d for d in decode_theorem_detections(
                            det_out,
                            det_theorem_files,
                            score_threshold=args.auto_detect_threshold,
                            top_k=args.detector_top_k,
                        )
                        if is_allowed_theorem_candidate(str(d["theorem_file"]), target_rel_from_drawings)
                    ]
                    del det_out
                    if auto_detections:
                        main_vp = cap["render"]["layout"]["mainViewport"]
                        frame_size = float(cap["render"]["layout"].get("frameSize", 512))
                        auto_candidates = [
                            convert_detection_to_candidate(
                                d,
                                main_vp,
                                drawings_root,
                                frame_size=frame_size,
                                theorem_json_cache=theorem_json_cache,
                            )
                            for d in auto_detections
                        ]
                        auto_sub_res = page.evaluate(
                            "async (args) => await window.__sakuzuAutomation.submitTheoremCandidates(args.cands, args.opts)",
                            {"cands": auto_candidates, "opts": {"disableOnEmpty": False}},
                        )
                        if auto_sub_res.get("accepted"):
                            greedy_actions.append({
                                "kind": "submit_candidates",
                                "candidates": strip_theorem_json(auto_candidates),
                                "options": {"disableOnEmpty": False},
                            })
                            auto_detect_bytes: bytes | None = None
                            if save_images or args.headed:
                                target_path = (
                                    images_dir / f"detect_auto_{step_i:04d}.png"
                                    if save_images
                                    else None
                                )
                                auto_detect_bytes = render_or_save_detection_overlay(
                                    curr_bytes,
                                    auto_detections,
                                    target_path,
                                )
                            goal_sat = goal_eval.get("satisfiedCount", 0) if isinstance(goal_eval, dict) else 0
                            goal_tot = goal_eval.get("totalCount", 0) if isinstance(goal_eval, dict) else 0
                            sel_name = Path(str(auto_sub_res.get("selectedTheoremFile", ""))).stem
                            top_d = auto_detections[0]
                            monitor_logs.append(
                                f"Step {step_i:02d} [AUTO-DETECT] ({len(auto_detections)} hits) -> "
                                f"selected={sel_name} (top s={top_d['score']:.2f}, a={top_d['angle_deg']:.0f}°)"
                            )
                            trace.append({
                                "step": step_i,
                                "u": None,
                                "v": None,
                                "rank_used": None,
                                "peak_prob": None,
                                "ok": True,
                                "action_kind": "auto_theorem_detect",
                                "mode": auto_sub_res.get("mode", "theorem_matching"),
                                "theorem_applied": False,
                                "detected_candidates": auto_detections,
                                "theorem_detect": auto_sub_res,
                                "message": f"auto-detected: {sel_name}",
                                "goal_satisfied": goal_sat,
                                "goal_total": goal_tot,
                            })
                            if args.headed and auto_detect_bytes is not None:
                                update_headed_monitor(
                                    page,
                                    left_data_url=encode_png_data_url(auto_detect_bytes),
                                    right_data_url=cap["goalDataUrl"],
                                    left_caption=f"Auto TheoremDetectorNet OBB -> {sel_name}",
                                    status_text=f"Step {step_i + 1}/{args.max_steps} | AUTO DETECT | goal={goal_sat}/{goal_tot} | {sel_name}",
                                    log_lines=monitor_logs,
                                )
                                if step_delay_ms > 0:
                                    page.wait_for_timeout(step_delay_ms * 1.1)
                            last_action_kind = "auto_theorem_detect"
                            recent_click_cells.clear()
                            continue
                    # 閾値以上の未適用・未却下候補がないため、この盤面では通常モードAIへ委ねる
                    exhausted_auto_detect_boards.add(board_key)

            step_value_pred: float | None = None
            with torch.inference_mode(), infer_ctx():
                if use_value_head:
                    logits, val_logit = model(img_pair, return_value=True)
                    step_value_pred = float(torch.sigmoid(val_logit.float()).item())
                else:
                    logits = model(img_pair)  # (1, hm_size, hm_size)
                hm_probs = torch.softmax(logits.float().flatten(1), dim=1).view(hm_size, hm_size)
            del logits

            peaks = extract_nms_peaks(hm_probs, kernel_size=7, max_peaks=16)
            pick_rank = tried_rank_by_state.get(curr_hash, 0)
            max_rank = min(len(peaks), 12)
            while pick_rank < max_rank:
                cand_u, cand_v, _ = peaks[pick_rank]
                cand_cell = (int(round(cand_u * hm_size)), int(round(cand_v * hm_size)))
                is_1step_loop = (
                    len(recent_click_cells) >= 2
                    and recent_click_cells[-1] == cand_cell
                    and recent_click_cells[-2] == cand_cell
                )
                is_2step_loop = (
                    len(recent_click_cells) >= 4
                    and recent_click_cells[-2] == cand_cell
                    and recent_click_cells[-4] == cand_cell
                    and recent_click_cells[-1] == recent_click_cells[-3]
                )
                if not is_1step_loop and not is_2step_loop:
                    break
                pick_rank += 1
            if pick_rank >= max_rank:
                stop_reason = "stalled"
                monitor_logs.append(f"Step {step_i:02d}: all top-{pick_rank} NMS peaks exhausted on this state -> stop")
                break
            tried_rank_by_state[curr_hash] = pick_rank + 1
            u, v, peak_prob = peaks[pick_rank]
            recent_click_cells.append((int(round(u * hm_size)), int(round(v * hm_size))))
            if len(recent_click_cells) > 12:
                recent_click_cells = recent_click_cells[-12:]

            heatmap_bytes: bytes | None = None
            if save_images or args.headed:
                hm_path = images_dir / f"heatmap_{step_i:04d}.png" if save_images else None
                heatmap_bytes = render_or_save_heatmap_overlay(
                    curr_bytes,
                    hm_probs,
                    hm_path,
                    click_uv=(u, v),
                )

            goal_sat = goal_eval.get("satisfiedCount", 0) if isinstance(goal_eval, dict) else 0
            goal_tot = goal_eval.get("totalCount", 0) if isinstance(goal_eval, dict) else 0
            val_hud = f" | V={step_value_pred:.2f}" if step_value_pred is not None else ""
            if args.headed and heatmap_bytes is not None:
                update_headed_monitor(
                    page,
                    left_data_url=encode_png_data_url(heatmap_bytes),
                    right_data_url=cap["goalDataUrl"],
                    left_caption=f"AI Vision — Step {step_i + 1}/{args.max_steps} (NMS peak #{pick_rank}, p={peak_prob:.3f}{val_hud})",
                    status_text=f"Step {step_i + 1}/{args.max_steps} | mode={cap['mode']} | goal={goal_sat}/{goal_tot}{val_hud} | clicking ({u:.3f}, {v:.3f})",
                    log_lines=monitor_logs,
                )
                if step_delay_ms > 0:
                    page.wait_for_timeout(step_delay_ms * 0.45)

            click_res = page.evaluate(
                "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                {"u": u, "v": v},
            )
            greedy_actions.append({"kind": "click", "u": round(u, 5), "v": round(v, 5)})
            last_action_kind = str(click_res.get("actionKind", ""))

            # 定理適用モード要求が返ったら、定理検出AI（またはオラクル）で候補を取得して投入する
            theorem_detect_res: dict[str, Any] | None = None
            raw_detections: list[dict[str, Any]] | None = None
            detect_bytes: bytes | None = None
            if click_res.get("requestTheoremDetect"):
                if detector_model is not None:
                    det_pair = (
                        img_pair
                        if det_img_size == img_size
                        else torch.cat(
                            [png_to_tensor(curr_bytes, det_img_size), png_to_tensor(goal_bytes, det_img_size)],
                            dim=0,
                        ).unsqueeze(0).to(device)
                    )
                    with torch.inference_mode(), infer_ctx():
                        det_out = {k: v.float() for k, v in detector_model(det_pair).items()}
                    raw_detections = [
                        d for d in decode_theorem_detections(
                            det_out,
                            det_theorem_files,
                            score_threshold=args.detector_threshold,
                            top_k=args.detector_top_k,
                        )
                        if is_allowed_theorem_candidate(str(d["theorem_file"]), target_rel_from_drawings)
                    ]
                    del det_out
                    if save_images or args.headed:
                        det_path = images_dir / f"detect_{step_i:04d}.png" if save_images else None
                        detect_bytes = render_or_save_detection_overlay(
                            curr_bytes,
                            raw_detections,
                            det_path,
                        )
                    main_vp = cap["render"]["layout"]["mainViewport"]
                    frame_size = float(cap["render"]["layout"].get("frameSize", 512))
                    candidates = [
                        convert_detection_to_candidate(
                            d,
                            main_vp,
                            drawings_root,
                            frame_size=frame_size,
                            theorem_json_cache=theorem_json_cache,
                        )
                        for d in raw_detections
                    ]
                elif args.oracle_theorem_detect:
                    candidates = oracle_candidates
                else:
                    candidates = []

                theorem_detect_res = page.evaluate(
                    "async (cands) => await window.__sakuzuAutomation.submitTheoremCandidates(cands)",
                    candidates,
                )
                greedy_actions.append({
                    "kind": "submit_candidates",
                    "candidates": strip_theorem_json(candidates),
                })

            goal_eval = click_res.get("goalEvaluation") or goal_eval
            goal_sat = goal_eval.get("satisfiedCount", 0) if isinstance(goal_eval, dict) else 0
            goal_tot = goal_eval.get("totalCount", 0) if isinstance(goal_eval, dict) else 0

            log_entry = (
                f"Step {step_i:02d} [peak#{pick_rank}] ({u:.3f},{v:.3f}) -> "
                f"{click_res['actionKind']} (mode={click_res['mode']}, ok={click_res['ok']})"
            )
            if raw_detections is not None:
                top_str = (
                    f"{Path(raw_detections[0]['theorem_file']).stem} s={raw_detections[0]['score']:.2f} "
                    f"a={raw_detections[0]['angle_deg']:.0f}°"
                    if raw_detections
                    else "0 hits"
                )
                log_entry += f" | detect({len(raw_detections)}): {top_str}"
            if theorem_detect_res is not None:
                log_entry += f" -> accepted={theorem_detect_res.get('accepted')}"
            if click_res.get("message"):
                log_entry += f" | {click_res['message']}"
            monitor_logs.append(log_entry)

            trace.append({
                "step": step_i,
                "u": round(u, 4),
                "v": round(v, 4),
                "rank_used": pick_rank,
                "peak_prob": round(peak_prob, 5),
                "value_pred": round(step_value_pred, 4) if step_value_pred is not None else None,
                "ok": bool(click_res["ok"]),
                "action_kind": click_res["actionKind"],
                "mode": click_res["mode"],
                "theorem_applied": bool(click_res["theoremApplied"]),
                "detected_candidates": raw_detections,
                "theorem_detect": theorem_detect_res,
                "message": click_res["message"],
                "goal_satisfied": goal_sat,
                "goal_total": goal_tot,
            })

            if args.headed:
                if detect_bytes is not None:
                    update_headed_monitor(
                        page,
                        left_data_url=encode_png_data_url(detect_bytes),
                        right_data_url=cap["goalDataUrl"],
                        left_caption=f"TheoremDetectorNet OBB ({len(raw_detections or [])} candidates)",
                        status_text=f"Step {step_i + 1}/{args.max_steps} | mode={click_res['mode']} | goal={goal_sat}/{goal_tot} | {click_res['actionKind']}",
                        log_lines=monitor_logs,
                    )
                    if step_delay_ms > 0:
                        page.wait_for_timeout(step_delay_ms * 1.1)
                else:
                    post_cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
                    update_headed_monitor(
                        page,
                        left_data_url=post_cap["currDataUrl"],
                        right_data_url=post_cap["goalDataUrl"],
                        left_caption=f"After Step {step_i + 1} — {click_res['actionKind']}",
                        status_text=f"Step {step_i + 1}/{args.max_steps} | mode={click_res['mode']} | goal={goal_sat}/{goal_tot}",
                        log_lines=monitor_logs,
                    )
                    if step_delay_ms > 0:
                        page.wait_for_timeout(step_delay_ms * 0.55)

            if isinstance(goal_eval, dict) and goal_eval.get("completed"):
                stop_reason = "proved"
                break

        final_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        if args.headed:
            final_cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
            update_headed_monitor(
                page,
                left_data_url=final_cap["currDataUrl"],
                right_data_url=final_cap["goalDataUrl"],
                left_caption=f"Finished ({stop_reason})",
                status_text=f"DONE | proved={stop_reason == 'proved'} | stop={stop_reason} | steps={len(trace)}",
                log_lines=monitor_logs + [f"=== Finished: stop={stop_reason}, proved={stop_reason == 'proved'} ==="],
            )
            page.wait_for_timeout(1200 if not is_batch else 600)

        elapsed = time.perf_counter() - t0
        summary = {
            "theorem": drawing_path.stem,
            "relative_path": rel_posix,
            "source_drawing_path": str(drawing_path),
            "arch": "PureClickGeometryNet+TheoremDetectorNet" if detector_model is not None else "PureClickGeometryNet",
            "detector_mode": detector_mode,
            "auto_theorem_detect": bool(args.auto_theorem_detect),
            "auto_detect_threshold": float(args.auto_detect_threshold),
            "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
            "search_mode": "greedy",
            "use_value_head": use_value_head,
            "value_weight": float(args.value_weight),
            "beam_width": 1,
            "branch_k": 1,
            "expansions": len(trace),
            "stop_reason": stop_reason,
            "proved": stop_reason == "proved",
            "steps": len(trace),
            "elapsed_sec": round(elapsed, 3),
            "goal_evaluation": goal_eval,
            "new_shapes": final_state["shapeCount"] - initial_state["shapeCount"],
            "new_relations": final_state["relationCount"] - initial_state["relationCount"],
            "new_statements": final_state["statementCount"] - initial_state["statementCount"],
            "error": None,
            "backplay": backplay["meta"] if backplay is not None else None,
            "replay_actions": greedy_actions,
            "trace": trace,
        }
        (out_dir / "eval_result.json").write_text(
            json.dumps(summary, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        return summary

    def eval_one_beam(page: Any, drawing_path: Path, idx: int, total: int) -> dict[str, Any]:
        """Phase 5B-1: Top-K NMS ピーク分岐ビーム探索による自律証明評価を実行する。"""
        drawing_data = json.loads(drawing_path.read_text(encoding="utf-8"))
        cur_input_root, rel_posix = get_drawing_meta(drawing_path)
        backplay = resolve_backplay_setup(
            drawing_path,
            cur_input_root,
            trace_dir=backplay_trace_dir,
            trace_index=backplay_index,
            default_remaining_clicks=backplay_default_remaining,
            plan_map=backplay_plan_map,
            drawings_root=drawings_root,
            theorem_json_cache=theorem_json_cache,
            default_max_steps=int(args.max_steps),
            auto_max_steps=backplay_auto_max_steps,
            default_max_expansions=int(args.max_expansions),
        )
        effective_max_steps = backplay["effective_max_steps"] if backplay is not None else int(args.max_steps)
        effective_max_expansions = backplay["effective_max_expansions"] if backplay is not None else int(args.max_expansions)
        try:
            target_rel_from_drawings = drawing_path.resolve().relative_to(drawings_root.resolve()).as_posix()
        except ValueError:
            target_rel_from_drawings = rel_posix
        oracle_candidates = build_oracle_candidates(drawing_data, drawings_root) if args.oracle_theorem_detect else []
        out_dir = resolve_problem_out_dir(drawing_path, rel_posix)
        out_dir.mkdir(parents=True, exist_ok=True)
        images_dir = out_dir / "images"
        if save_images:
            images_dir.mkdir(parents=True, exist_ok=True)

        if args.headed:
            bp_label = f" [BP n={backplay['meta']['remaining_clicks']}]" if backplay is not None else ""
            install_headed_monitor(
                page,
                f"[{idx + 1}/{total}] {drawing_path.stem} (Beam B={args.beam_width}, K={args.branch_k}){bp_label}",
                detector_mode,
            )

        page.evaluate("() => window.__sakuzuAutomation.reset()")
        init_res = page.evaluate(
            "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
            drawing_data,
        )
        initial_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        init_cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
        init_goal_eval = init_res["goalEvaluation"]
        browser_cached_theorems: set[str] = set()
        root_actions: list[dict[str, Any]] = []
        if backplay is not None and backplay["prefix_actions_ipc"]:
            bp_rep = page.evaluate(
                "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                backplay["prefix_actions_ipc"],
            )
            initial_state = bp_rep["stateSummary"]
            init_cap = bp_rep["capture"]
            init_goal_eval = bp_rep["goalEvaluation"]
            for act in backplay["prefix_actions_ipc"]:
                if act.get("kind") == "submit_candidates":
                    for c in act.get("candidates") or []:
                        th_file = str(c.get("theoremFile", ""))
                        if th_file and c.get("theoremJson") is not None:
                            browser_cached_theorems.add(th_file)
            root_actions = list(backplay["prefix_actions_slim"])

        init_curr_bytes = decode_data_url_png(init_cap["currDataUrl"])
        init_goal_bytes = decode_data_url_png(init_cap["goalDataUrl"])
        init_hash = hashlib.sha256(init_curr_bytes).hexdigest()
        init_sat = int(init_goal_eval.get("satisfiedCount", 0)) if isinstance(init_goal_eval, dict) else 0
        init_tot = int(init_goal_eval.get("totalCount", 0)) if isinstance(init_goal_eval, dict) else 0

        value_cache: dict[str, float] = {}
        root_value_pred: float | None = None
        if use_value_head:
            root_value_pred = evaluate_values_batch([(init_curr_bytes, init_goal_bytes)])[0]
            value_cache[init_hash] = root_value_pred

        root_node = BeamNode(
            actions=root_actions,
            trace=[],
            curr_bytes=init_curr_bytes,
            goal_bytes=init_goal_bytes,
            curr_hash=init_hash,
            mode=str(init_cap["mode"]),
            cap_meta={
                "layout": (init_cap.get("render") or {}).get("layout") or {},
                "progress": (init_cap.get("render") or {}).get("progress") or {},
                "theoremDetectDisabled": bool(init_cap.get("theoremDetectDisabled", False)),
            },
            goal_evaluation=init_goal_eval,
            shape_count=int(initial_state["shapeCount"]),
            relation_count=int(initial_state["relationCount"]),
            statement_count=int(initial_state["statementCount"]),
            value_pred=root_value_pred,
            score=score_beam_node(
                init_sat,
                init_tot,
                0.0,
                1,
                0,
                0,
                0,
                0,
                value_pred=root_value_pred,
                value_weight=float(args.value_weight),
            ),
        )

        # ブラウザ側の theoremJsonCache へ登録済みの定理ファイルを記録し、2回目以降のIPC送信を軽量化する
        def prepare_candidates_for_ipc(raw_cands: list[dict[str, Any]]) -> list[dict[str, Any]]:
            out_cands: list[dict[str, Any]] = []
            for c in raw_cands:
                th_file = str(c.get("theoremFile", ""))
                if th_file in browser_cached_theorems:
                    out_cands.append({k: v for k, v in c.items() if k != "theoremJson"})
                else:
                    out_cands.append(c)
                    if c.get("theoremJson") is not None and th_file:
                        browser_cached_theorems.add(th_file)
            return out_cands

        def run_detector_for_node(
            node: BeamNode,
            threshold: float,
        ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
            if detector_model is None:
                return [], []
            det_pair = torch.cat(
                [png_to_tensor(node.curr_bytes, det_img_size), png_to_tensor(node.goal_bytes, det_img_size)],
                dim=0,
            ).unsqueeze(0).to(device)
            with torch.inference_mode(), infer_ctx():
                det_out = {k: v.float() for k, v in detector_model(det_pair).items()}
            raw_dets = [
                d for d in decode_theorem_detections(
                    det_out,
                    det_theorem_files,
                    score_threshold=threshold,
                    top_k=args.detector_top_k,
                )
                if is_allowed_theorem_candidate(str(d["theorem_file"]), target_rel_from_drawings)
            ]
            del det_pair, det_out
            if not raw_dets:
                return [], []
            layout = node.cap_meta.get("layout") or {}
            main_vp = layout.get("mainViewport")
            if not isinstance(main_vp, dict):
                return raw_dets, []
            frame_size = float(layout.get("frameSize", 512))
            cands = [
                convert_detection_to_candidate(
                    d,
                    main_vp,
                    drawings_root,
                    frame_size=frame_size,
                    theorem_json_cache=theorem_json_cache,
                )
                for d in raw_dets
            ]
            return raw_dets, cands

        def build_child_from_replay(
            parent: BeamNode,
            child_actions: list[dict[str, Any]],
            rep: dict[str, Any],
            trace_entry: dict[str, Any],
            step_log_prob: float,
            last_action_kind: str,
            miss_delta: int,
            th_applied_delta: int,
            exhausted_boards: set[str],
        ) -> BeamNode:
            cap = rep["capture"]
            c_bytes = decode_data_url_png(cap["currDataUrl"])
            g_bytes = decode_data_url_png(cap["goalDataUrl"])
            c_hash = hashlib.sha256(c_bytes).hexdigest()
            g_eval = rep.get("goalEvaluation") or cap.get("goalEvaluation") or parent.goal_evaluation
            g_sat = int(g_eval.get("satisfiedCount", 0)) if isinstance(g_eval, dict) else 0
            g_tot = int(g_eval.get("totalCount", 0)) if isinstance(g_eval, dict) else 0
            st = rep.get("stateSummary") or {}
            sh_cnt = int(st.get("shapeCount", parent.shape_count))
            rel_cnt = int(st.get("relationCount", parent.relation_count))
            stmt_cnt = int(st.get("statementCount", parent.statement_count))
            new_trace = parent.trace + [trace_entry]
            cum_lp = parent.cum_log_prob + step_log_prob
            misses = parent.miss_count + miss_delta
            th_applied = parent.theorem_applied_count + th_applied_delta
            node_value_pred = value_cache.get(c_hash) if use_value_head else None
            if node_value_pred is not None:
                trace_entry["value_pred"] = round(node_value_pred, 4)
            node_score = score_beam_node(
                goal_satisfied=g_sat,
                goal_total=g_tot,
                cum_log_prob=cum_lp,
                step_count=len(new_trace),
                new_relations=rel_cnt - int(initial_state["relationCount"]),
                new_shapes=sh_cnt - int(initial_state["shapeCount"]),
                theorem_applied_count=th_applied,
                miss_count=misses,
                value_pred=node_value_pred,
                value_weight=float(args.value_weight),
                matching_bonus=compute_matching_progress_bonus(str(cap["mode"]), new_trace),
            )
            return BeamNode(
                actions=child_actions,
                trace=new_trace,
                curr_bytes=c_bytes,
                goal_bytes=g_bytes,
                curr_hash=c_hash,
                mode=str(cap["mode"]),
                cap_meta={
                    "layout": (cap.get("render") or {}).get("layout") or {},
                    "progress": (cap.get("render") or {}).get("progress") or {},
                    "theoremDetectDisabled": bool(cap.get("theoremDetectDisabled", False)),
                },
                goal_evaluation=g_eval,
                shape_count=sh_cnt,
                relation_count=rel_cnt,
                statement_count=stmt_cnt,
                cum_log_prob=cum_lp,
                miss_count=misses,
                theorem_applied_count=th_applied,
                value_pred=node_value_pred,
                score=node_score,
                last_action_kind=last_action_kind,
                exhausted_auto_detect_boards=set(exhausted_boards),
            )

        t0 = time.perf_counter()
        beam: list[BeamNode] = [root_node]
        best_overall: BeamNode | None = None
        proved_node: BeamNode | None = None
        visited_best_score: dict[str, float] = {}
        expansions = 0
        stop_reason = "max_steps"
        monitor_logs: list[str] = []

        init_sh_cnt = int(initial_state["shapeCount"])
        init_rel_cnt = int(initial_state["relationCount"])

        def is_better_node(a: BeamNode, b: BeamNode) -> bool:
            a_sat = int((a.goal_evaluation or {}).get("satisfiedCount", 0))
            b_sat = int((b.goal_evaluation or {}).get("satisfiedCount", 0))
            if a_sat != b_sat:
                return a_sat > b_sat
            a_prog = (a.relation_count > init_rel_cnt) or (a.shape_count > init_sh_cnt) or (a.theorem_applied_count > 0)
            b_prog = (b.relation_count > init_rel_cnt) or (b.shape_count > init_sh_cnt) or (b.theorem_applied_count > 0)
            if a_prog != b_prog:
                return a_prog
            return a.score > b.score

        for depth in range(effective_max_steps):
            if not beam:
                stop_reason = "beam_exhausted"
                break
            if expansions >= effective_max_expansions:
                stop_reason = "max_expansions"
                break

            # ビーム内の全ノードを省メモリチャンク（最大4）で FP16 GPU 推論する
            beam_probs_list: list[Any] = []
            for b_start in range(0, len(beam), 4):
                b_chunk = beam[b_start : b_start + 4]
                batch_tensors = [
                    torch.cat(
                        [png_to_tensor(n.curr_bytes, img_size), png_to_tensor(n.goal_bytes, img_size)],
                        dim=0,
                    )
                    for n in b_chunk
                ]
                batch_pair = torch.stack(batch_tensors, dim=0).to(device)
                with torch.inference_mode(), infer_ctx():
                    if use_value_head:
                        batch_logits, batch_val_logits = model(batch_pair, return_value=True)
                        batch_vals = torch.sigmoid(batch_val_logits.float()).cpu().tolist()
                        for n_i, v_i in zip(b_chunk, batch_vals):
                            value_cache[n_i.curr_hash] = float(v_i)
                    else:
                        batch_logits = model(batch_pair)  # (B, hm_size, hm_size)
                    chunk_probs = torch.softmax(batch_logits.float().flatten(1), dim=1).view(-1, hm_size, hm_size)
                for p_i in range(chunk_probs.shape[0]):
                    beam_probs_list.append(chunk_probs[p_i])
                del batch_pair, batch_logits, chunk_probs
            batch_probs = beam_probs_list

            raw_next_candidates: list[BeamNode] = []

            for b_idx, node in enumerate(beam):
                if expansions >= effective_max_expansions or proved_node is not None:
                    break

                parent_exhausted = set(node.exhausted_auto_detect_boards)
                board_key = f"{node.shape_count}:{node.relation_count}"
                completed_slots = int((node.cap_meta.get("progress") or {}).get("completedSlots", 0))

                # 1. --auto-theorem-detect 枝（通常モードかつ途中操作なし時、定理適用ルートを並列分岐させる）
                if (
                    args.auto_theorem_detect
                    and detector_model is not None
                    and node.mode == "normal"
                    and node.last_action_kind not in ("tool_select", "enter_enum_select", "enum_select")
                    and completed_slots == 0
                    and not node.cap_meta.get("theoremDetectDisabled", False)
                    and board_key not in parent_exhausted
                ):
                    parent_exhausted.add(board_key)
                    auto_dets, auto_cands = run_detector_for_node(node, args.auto_detect_threshold)
                    if auto_cands and expansions < effective_max_expansions:
                        expansions += 1
                        ipc_cands = prepare_candidates_for_ipc(auto_cands)
                        auto_action = {
                            "kind": "submit_candidates",
                            "candidates": ipc_cands,
                            "options": {"disableOnEmpty": False},
                        }
                        child_actions = list(node.actions) + [auto_action]
                        rep = page.evaluate(
                            "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                            child_actions,
                        )
                        sub_res = rep.get("lastSubmitResult") or {}
                        if sub_res.get("accepted"):
                            top_score = float(auto_dets[0]["score"]) if auto_dets else 0.5
                            sel_name = Path(str(sub_res.get("selectedTheoremFile", ""))).stem
                            g_eval = rep.get("goalEvaluation") or {}
                            tr_entry = {
                                "step": depth,
                                "u": None,
                                "v": None,
                                "rank_used": None,
                                "peak_prob": round(top_score, 5),
                                "ok": True,
                                "action_kind": "auto_theorem_detect",
                                "mode": sub_res.get("mode", "theorem_matching"),
                                "theorem_applied": False,
                                "detected_candidates": auto_dets,
                                "theorem_detect": sub_res,
                                "message": f"auto-detected: {sel_name}",
                                "goal_satisfied": int(g_eval.get("satisfiedCount", 0)) if isinstance(g_eval, dict) else 0,
                                "goal_total": int(g_eval.get("totalCount", 0)) if isinstance(g_eval, dict) else 0,
                            }
                            child_node = build_child_from_replay(
                                parent=node,
                                child_actions=child_actions,
                                rep=rep,
                                trace_entry=tr_entry,
                                step_log_prob=math.log(max(top_score, 1e-4)),
                                last_action_kind="auto_theorem_detect",
                                miss_delta=0,
                                th_applied_delta=0,
                                exhausted_boards=parent_exhausted,
                            )
                            raw_next_candidates.append(child_node)

                # 2. 通常モード / 対応付けモードの Top-K NMS ピーク展開
                hm_probs = batch_probs[b_idx]
                peaks = extract_nms_peaks(hm_probs, kernel_size=7, max_peaks=args.branch_k)
                for rank, (u, v, peak_prob) in enumerate(peaks):
                    if expansions >= effective_max_expansions or proved_node is not None:
                        break
                    if rank > 0 and peak_prob < 1e-4:
                        break
                    expansions += 1
                    click_action = {"kind": "click", "u": round(u, 5), "v": round(v, 5)}
                    child_actions = list(node.actions) + [click_action]
                    rep = page.evaluate(
                        "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                        child_actions,
                    )
                    click_res = rep.get("lastClickResult") or {}
                    raw_dets: list[dict[str, Any]] | None = None
                    th_detect_res: dict[str, Any] | None = None

                    # 定理適用アイコンをクリックした場合は、続けて候補投入し最新状態を取得する
                    if click_res.get("requestTheoremDetect"):
                        if detector_model is not None:
                            raw_dets, raw_cands = run_detector_for_node(node, args.detector_threshold)
                        elif args.oracle_theorem_detect:
                            raw_cands = oracle_candidates
                        else:
                            raw_cands = []
                        ipc_cands = prepare_candidates_for_ipc(raw_cands)
                        submit_action = {"kind": "submit_candidates", "candidates": ipc_cands}
                        sub_bundle = page.evaluate(
                            """async (cands) => {
                                const sub = await window.__sakuzuAutomation.submitTheoremCandidates(cands);
                                const cap = window.__sakuzuAutomation.captureAiWorkspace();
                                const st = window.__sakuzuAutomation.getStateSummary();
                                return { sub, cap, st };
                            }""",
                            ipc_cands,
                        )
                        th_detect_res = sub_bundle["sub"]
                        child_actions.append(submit_action)
                        rep = {
                            "replayedCount": len(child_actions),
                            "lastClickResult": click_res,
                            "lastSubmitResult": th_detect_res,
                            "capture": sub_bundle["cap"],
                            "goalEvaluation": sub_bundle["cap"].get("goalEvaluation"),
                            "stateSummary": sub_bundle["st"],
                        }

                    g_eval = rep.get("goalEvaluation") or {}
                    g_sat = int(g_eval.get("satisfiedCount", 0)) if isinstance(g_eval, dict) else 0
                    g_tot = int(g_eval.get("totalCount", 0)) if isinstance(g_eval, dict) else 0
                    tr_entry = {
                        "step": depth,
                        "u": round(u, 4),
                        "v": round(v, 4),
                        "rank_used": rank,
                        "peak_prob": round(peak_prob, 5),
                        "ok": bool(click_res.get("ok", False)),
                        "action_kind": str(click_res.get("actionKind", "miss")),
                        "mode": str(rep["capture"]["mode"]),
                        "theorem_applied": bool(click_res.get("theoremApplied", False)),
                        "detected_candidates": raw_dets,
                        "theorem_detect": th_detect_res,
                        "message": click_res.get("message"),
                        "goal_satisfied": g_sat,
                        "goal_total": g_tot,
                    }
                    click_ak = str(click_res.get("actionKind", "miss"))
                    is_bad_step = (not click_res.get("ok")) or click_ak in (
                        "miss",
                        "theorem_match_none",
                        "theorem_hypothesis_failed",
                    )
                    child_node = build_child_from_replay(
                        parent=node,
                        child_actions=child_actions,
                        rep=rep,
                        trace_entry=tr_entry,
                        step_log_prob=math.log(max(peak_prob, 1e-6)),
                        last_action_kind=click_ak,
                        miss_delta=1 if is_bad_step else 0,
                        th_applied_delta=1 if click_res.get("theoremApplied") else 0,
                        exhausted_boards=parent_exhausted,
                    )

                    if isinstance(g_eval, dict) and g_eval.get("completed"):
                        proved_node = child_node
                        best_overall = child_node
                        stop_reason = "proved"
                        break

                    # 盤面・モード・図形数・関係数のいずれも変化しない手は枝刈り
                    no_change = (
                        child_node.curr_hash == node.curr_hash
                        and child_node.mode == node.mode
                        and child_node.shape_count == node.shape_count
                        and child_node.relation_count == node.relation_count
                    )
                    if no_change:
                        continue

                    raw_next_candidates.append(child_node)

            if proved_node is not None:
                break
            if not raw_next_candidates:
                stop_reason = "beam_exhausted"
                break

            # Phase 5B-2: 未評価の候補ノード群に対して Value Head V(curr, goal) をバッチ推論してスコアへ反映する
            if use_value_head:
                unseen_hashes: list[str] = []
                unseen_pairs: list[tuple[bytes, bytes]] = []
                unseen_seen: set[str] = set()
                for cand_n in raw_next_candidates:
                    if cand_n.curr_hash not in value_cache and cand_n.curr_hash not in unseen_seen:
                        unseen_seen.add(cand_n.curr_hash)
                        unseen_hashes.append(cand_n.curr_hash)
                        unseen_pairs.append((cand_n.curr_bytes, cand_n.goal_bytes))
                if unseen_pairs:
                    pred_vals = evaluate_values_batch(unseen_pairs)
                    for h_key, v_val in zip(unseen_hashes, pred_vals):
                        value_cache[h_key] = float(v_val)
                for cand_n in raw_next_candidates:
                    v_pred = value_cache.get(cand_n.curr_hash)
                    cand_n.value_pred = v_pred
                    if v_pred is not None and cand_n.trace:
                        cand_n.trace[-1]["value_pred"] = round(v_pred, 4)
                    g_ev = cand_n.goal_evaluation or {}
                    g_s = int(g_ev.get("satisfiedCount", 0)) if isinstance(g_ev, dict) else 0
                    g_t = int(g_ev.get("totalCount", 0)) if isinstance(g_ev, dict) else 0
                    cand_n.score = score_beam_node(
                        goal_satisfied=g_s,
                        goal_total=g_t,
                        cum_log_prob=cand_n.cum_log_prob,
                        step_count=len(cand_n.trace),
                        new_relations=cand_n.relation_count - int(initial_state["relationCount"]),
                        new_shapes=cand_n.shape_count - int(initial_state["shapeCount"]),
                        theorem_applied_count=cand_n.theorem_applied_count,
                        miss_count=cand_n.miss_count,
                        value_pred=v_pred,
                        value_weight=float(args.value_weight),
                        matching_bonus=compute_matching_progress_bonus(cand_n.mode, cand_n.trace),
                    )

            next_candidates: list[BeamNode] = []
            for cand_n in raw_next_candidates:
                if best_overall is None or is_better_node(cand_n, best_overall):
                    best_overall = cand_n
                if cand_n.curr_hash == init_hash and cand_n.mode == "normal":
                    continue
                if (
                    cand_n.curr_hash in visited_best_score
                    and cand_n.score <= visited_best_score[cand_n.curr_hash] + 1e-6
                ):
                    continue
                visited_best_score[cand_n.curr_hash] = cand_n.score
                next_candidates.append(cand_n)

            if not next_candidates:
                stop_reason = "beam_exhausted"
                break

            next_candidates.sort(key=lambda n: n.score, reverse=True)
            dedup_beam: list[BeamNode] = []
            seen_hashes: set[str] = set()
            for cand_n in next_candidates:
                if cand_n.curr_hash in seen_hashes:
                    continue
                seen_hashes.add(cand_n.curr_hash)
                dedup_beam.append(cand_n)
                if len(dedup_beam) >= args.beam_width:
                    break

            # theorem_matching 進行中の健全な枝が通常モード枝に押し出されないよう最大1枠を保護する
            if args.beam_width >= 2 and not any(n.mode == "theorem_matching" for n in dedup_beam):
                best_tm = next(
                    (
                        n for n in next_candidates
                        if n.mode == "theorem_matching"
                        and n.curr_hash not in seen_hashes
                        and n.last_action_kind not in ("theorem_match_none", "theorem_hypothesis_failed", "miss")
                    ),
                    None,
                )
                if best_tm is not None:
                    if len(dedup_beam) >= args.beam_width:
                        dedup_beam[-1] = best_tm
                    else:
                        dedup_beam.append(best_tm)
            beam = dedup_beam

            top_n = beam[0]
            top_sat = int((top_n.goal_evaluation or {}).get("satisfiedCount", 0))
            top_tot = int((top_n.goal_evaluation or {}).get("totalCount", 0))
            top_v_str = f" V={top_n.value_pred:.2f}" if top_n.value_pred is not None else ""
            monitor_logs.append(
                f"Depth {depth:02d} | beam={len(beam)} exp={expansions}/{args.max_expansions} | "
                f"top score={top_n.score:.2f}{top_v_str} goal={top_sat}/{top_tot} ({top_n.last_action_kind})"
            )
            if args.headed:
                update_headed_monitor(
                    page,
                    left_data_url=encode_png_data_url(top_n.curr_bytes),
                    right_data_url=encode_png_data_url(top_n.goal_bytes),
                    left_caption=f"Beam Top-1 — Depth {depth + 1}/{args.max_steps} (score={top_n.score:.2f}{top_v_str}, exp={expansions})",
                    status_text=f"Depth {depth + 1}/{args.max_steps} | beam={len(beam)} | goal={top_sat}/{top_tot}{top_v_str}",
                    log_lines=monitor_logs,
                )
                if step_delay_ms > 0:
                    page.wait_for_timeout(step_delay_ms * 0.5)

        chosen = proved_node if proved_node is not None else (best_overall if best_overall is not None else root_node)
        if save_images:
            (images_dir / "goal_0000.png").write_bytes(chosen.goal_bytes)
            (images_dir / "final_beam.png").write_bytes(chosen.curr_bytes)

        if args.headed:
            update_headed_monitor(
                page,
                left_data_url=encode_png_data_url(chosen.curr_bytes),
                right_data_url=encode_png_data_url(chosen.goal_bytes),
                left_caption=f"Beam Finished ({stop_reason}, exp={expansions})",
                status_text=f"DONE | proved={stop_reason == 'proved'} | steps={len(chosen.trace)} | exp={expansions}",
                log_lines=monitor_logs + [f"=== Finished: stop={stop_reason}, proved={stop_reason == 'proved'}, exp={expansions} ==="],
            )
            page.wait_for_timeout(1200 if not is_batch else 600)

        # 保存用に theoremJson を除いたクリーンなリプレイ行動列を作成する（5B-3 蒸留用）
        saved_replay_actions: list[dict[str, Any]] = []
        for act in chosen.actions:
            if act.get("kind") == "submit_candidates":
                slim_act = dict(act)
                slim_act["candidates"] = strip_theorem_json(list(act.get("candidates", [])))
                saved_replay_actions.append(slim_act)
            else:
                saved_replay_actions.append(act)

        elapsed = time.perf_counter() - t0
        summary = {
            "theorem": drawing_path.stem,
            "relative_path": rel_posix,
            "source_drawing_path": str(drawing_path),
            "arch": "PureClickGeometryNet+TheoremDetectorNet" if detector_model is not None else "PureClickGeometryNet",
            "detector_mode": detector_mode,
            "auto_theorem_detect": bool(args.auto_theorem_detect),
            "auto_detect_threshold": float(args.auto_detect_threshold),
            "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
            "search_mode": "beam",
            "use_value_head": use_value_head,
            "value_weight": float(args.value_weight),
            "root_value_pred": round(root_value_pred, 4) if root_value_pred is not None else None,
            "final_value_pred": round(chosen.value_pred, 4) if chosen.value_pred is not None else None,
            "beam_width": int(args.beam_width),
            "branch_k": int(args.branch_k),
            "expansions": expansions,
            "stop_reason": stop_reason,
            "proved": stop_reason == "proved",
            "steps": len(chosen.trace),
            "elapsed_sec": round(elapsed, 3),
            "goal_evaluation": chosen.goal_evaluation,
            "new_shapes": chosen.shape_count - int(initial_state["shapeCount"]),
            "new_relations": chosen.relation_count - int(initial_state["relationCount"]),
            "new_statements": chosen.statement_count - int(initial_state["statementCount"]),
            "error": None,
            "backplay": backplay["meta"] if backplay is not None else None,
            "replay_actions": saved_replay_actions,
            "trace": chosen.trace,
        }
        (out_dir / "eval_result.json").write_text(
            json.dumps(summary, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        return summary

    def eval_one_mcts(page: Any, drawing_path: Path, idx: int, total: int) -> dict[str, Any]:
        """Phase 5B-2: Policy + Value Head を用いた MCTS（PUCT）による自律証明探索を実行する。"""
        drawing_data = json.loads(drawing_path.read_text(encoding="utf-8"))
        cur_input_root, rel_posix = get_drawing_meta(drawing_path)
        backplay = resolve_backplay_setup(
            drawing_path,
            cur_input_root,
            trace_dir=backplay_trace_dir,
            trace_index=backplay_index,
            default_remaining_clicks=backplay_default_remaining,
            plan_map=backplay_plan_map,
            drawings_root=drawings_root,
            theorem_json_cache=theorem_json_cache,
            default_max_steps=int(args.max_steps),
            auto_max_steps=backplay_auto_max_steps,
            default_max_expansions=int(args.max_expansions),
        )
        effective_max_steps = backplay["effective_max_steps"] if backplay is not None else int(args.max_steps)
        effective_max_expansions = backplay["effective_max_expansions"] if backplay is not None else int(args.max_expansions)
        try:
            target_rel_from_drawings = drawing_path.resolve().relative_to(drawings_root.resolve()).as_posix()
        except ValueError:
            target_rel_from_drawings = rel_posix
        oracle_candidates = build_oracle_candidates(drawing_data, drawings_root) if args.oracle_theorem_detect else []
        out_dir = resolve_problem_out_dir(drawing_path, rel_posix)
        out_dir.mkdir(parents=True, exist_ok=True)
        images_dir = out_dir / "images"
        if save_images:
            images_dir.mkdir(parents=True, exist_ok=True)

        if args.headed:
            bp_label = f" [BP n={backplay['meta']['remaining_clicks']}]" if backplay is not None else ""
            install_headed_monitor(
                page,
                f"[{idx + 1}/{total}] {drawing_path.stem} (MCTS K={args.branch_k}, c={args.mcts_c_puct}){bp_label}",
                detector_mode,
            )

        page.evaluate("() => window.__sakuzuAutomation.reset()")
        init_res = page.evaluate(
            "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
            drawing_data,
        )
        initial_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        init_cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
        init_goal_eval = init_res["goalEvaluation"]
        browser_cached_theorems: set[str] = set()
        root_actions: list[dict[str, Any]] = []
        if backplay is not None and backplay["prefix_actions_ipc"]:
            bp_rep = page.evaluate(
                "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                backplay["prefix_actions_ipc"],
            )
            initial_state = bp_rep["stateSummary"]
            init_cap = bp_rep["capture"]
            init_goal_eval = bp_rep["goalEvaluation"]
            for act in backplay["prefix_actions_ipc"]:
                if act.get("kind") == "submit_candidates":
                    for c in act.get("candidates") or []:
                        th_file = str(c.get("theoremFile", ""))
                        if th_file and c.get("theoremJson") is not None:
                            browser_cached_theorems.add(th_file)
            root_actions = list(backplay["prefix_actions_slim"])

        init_curr_bytes = decode_data_url_png(init_cap["currDataUrl"])
        init_goal_bytes = decode_data_url_png(init_cap["goalDataUrl"])
        init_hash = hashlib.sha256(init_curr_bytes).hexdigest()

        root_node = MctsNode(
            actions=root_actions,
            trace=[],
            curr_bytes=init_curr_bytes,
            goal_bytes=init_goal_bytes,
            curr_hash=init_hash,
            mode=str(init_cap["mode"]),
            cap_meta={
                "layout": (init_cap.get("render") or {}).get("layout") or {},
                "progress": (init_cap.get("render") or {}).get("progress") or {},
                "theoremDetectDisabled": bool(init_cap.get("theoremDetectDisabled", False)),
            },
            goal_evaluation=init_goal_eval,
            shape_count=int(initial_state["shapeCount"]),
            relation_count=int(initial_state["relationCount"]),
            statement_count=int(initial_state["statementCount"]),
            depth=0,
        )

        mcts_theorem_top_m = max(1, int(getattr(args, "mcts_theorem_top_m", 3)))
        mcts_policy_temp = max(0.0, float(getattr(args, "mcts_policy_temperature", 1.0)))

        # Step AZ-2: 置換表（状態ハッシュごとの Policy/Value・Detector 推論キャッシュ）
        policy_tt: dict[str, tuple[list[tuple[float, float, float]], float | None]] = {}
        detector_tt: dict[tuple[str, float], tuple[list[dict[str, Any]], list[dict[str, Any]]]] = {}
        tt_stats: dict[str, int] = {
            "policy_hits": 0,
            "policy_misses": 0,
            "detector_hits": 0,
            "detector_misses": 0,
        }
        # Step AZ-2: 探索中の定理試行イベント一覧（AZ-3 の定理 AI 協調還流用）
        theorem_search_events: list[dict[str, Any]] = []
        event_nodes: list[tuple[int, MctsNode]] = []

        def slim_replay_actions(actions: list[dict[str, Any]]) -> list[dict[str, Any]]:
            out_acts: list[dict[str, Any]] = []
            for act in actions:
                if act.get("kind") == "submit_candidates":
                    s_act = dict(act)
                    s_act["candidates"] = strip_theorem_json(list(act.get("candidates", [])))
                    out_acts.append(s_act)
                else:
                    out_acts.append(act)
            return out_acts

        def record_theorem_event(
            *,
            parent_node: MctsNode,
            trigger: str,
            theorem_rank: int,
            det: dict[str, Any] | None,
            cand: dict[str, Any] | None,
            accepted: bool,
            selected_file: str | None = None,
        ) -> int:
            th_file = str(
                selected_file
                or (cand.get("theoremFile") if isinstance(cand, dict) else "")
                or (det.get("theorem_file") if isinstance(det, dict) else "")
            )
            score_val = float(
                det.get("score")
                if isinstance(det, dict) and det.get("score") is not None
                else (cand.get("score", 0.0) if isinstance(cand, dict) else 0.0)
            )
            ev_idx = len(theorem_search_events)
            theorem_search_events.append({
                "event_index": ev_idx,
                "depth": int(parent_node.depth),
                "trigger": trigger,
                "theorem_rank": int(theorem_rank),
                "curr_hash": parent_node.curr_hash,
                "prefix_actions": slim_replay_actions(parent_node.actions),
                "theorem_file": th_file,
                "score": round(score_val, 5),
                "detection": det,
                "accepted": bool(accepted),
                "theorem_applied": False,
                "led_to_proof": False,
                "visits": 0,
                "q_value": 0.0,
            })
            return ev_idx

        def prepare_candidates_for_ipc(raw_cands: list[dict[str, Any]]) -> list[dict[str, Any]]:
            out_cands: list[dict[str, Any]] = []
            for c in raw_cands:
                th_file = str(c.get("theoremFile", ""))
                if th_file in browser_cached_theorems:
                    out_cands.append({k: v for k, v in c.items() if k != "theoremJson"})
                else:
                    out_cands.append(c)
                    if c.get("theoremJson") is not None and th_file:
                        browser_cached_theorems.add(th_file)
            return out_cands

        def run_detector_for_node(
            node: MctsNode,
            threshold: float,
        ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
            if detector_model is None:
                return [], []
            cache_key = (node.curr_hash, round(float(threshold), 3))
            if cache_key in detector_tt:
                tt_stats["detector_hits"] += 1
                cached_dets, cached_cands = detector_tt[cache_key]
                return list(cached_dets), list(cached_cands)
            tt_stats["detector_misses"] += 1
            det_pair = torch.cat(
                [png_to_tensor(node.curr_bytes, det_img_size), png_to_tensor(node.goal_bytes, det_img_size)],
                dim=0,
            ).unsqueeze(0).to(device)
            with torch.inference_mode(), infer_ctx():
                det_out = {k: v.float() for k, v in detector_model(det_pair).items()}
            raw_dets = [
                d for d in decode_theorem_detections(
                    det_out,
                    det_theorem_files,
                    score_threshold=threshold,
                    top_k=args.detector_top_k,
                )
                if is_allowed_theorem_candidate(str(d["theorem_file"]), target_rel_from_drawings)
            ]
            del det_pair, det_out
            if not raw_dets:
                detector_tt[cache_key] = ([], [])
                return [], []
            layout = node.cap_meta.get("layout") or {}
            main_vp = layout.get("mainViewport")
            if not isinstance(main_vp, dict):
                detector_tt[cache_key] = (raw_dets, [])
                return raw_dets, []
            frame_size = float(layout.get("frameSize", 512))
            cands = [
                convert_detection_to_candidate(
                    d,
                    main_vp,
                    drawings_root,
                    frame_size=frame_size,
                    theorem_json_cache=theorem_json_cache,
                )
                for d in raw_dets
            ]
            detector_tt[cache_key] = (raw_dets, cands)
            return list(raw_dets), list(cands)

        def evaluate_mcts_node(node: MctsNode) -> float:
            """葉ノードで Policy（Top-K NMS ピーク）と Value Head 予測値 V(curr, goal) を置換表付きで評価する。"""
            if node.curr_hash in policy_tt:
                tt_stats["policy_hits"] += 1
                peaks, val_pred = policy_tt[node.curr_hash]
                peaks = list(peaks)
            else:
                tt_stats["policy_misses"] += 1
                img_pair = torch.cat(
                    [png_to_tensor(node.curr_bytes, img_size), png_to_tensor(node.goal_bytes, img_size)],
                    dim=0,
                ).unsqueeze(0).to(device)
                val_pred = None
                with torch.inference_mode(), infer_ctx():
                    if use_value_head:
                        logits, v_logit = model(img_pair, return_value=True)
                        val_pred = float(torch.sigmoid(v_logit.float()).item())
                    else:
                        logits = model(img_pair)
                    hm_probs = torch.softmax(logits.float().flatten(1), dim=1).view(hm_size, hm_size)
                del img_pair, logits
                peaks = extract_nms_peaks(hm_probs, kernel_size=7, max_peaks=args.branch_k)
                policy_tt[node.curr_hash] = (list(peaks), val_pred)
            pending: list[dict[str, Any]] = []

            board_key = f"{node.shape_count}:{node.relation_count}"
            completed_slots = int((node.cap_meta.get("progress") or {}).get("completedSlots", 0))
            if (
                args.auto_theorem_detect
                and detector_model is not None
                and node.mode == "normal"
                and node.last_action_kind not in ("tool_select", "enter_enum_select", "enum_select")
                and completed_slots == 0
                and not node.cap_meta.get("theoremDetectDisabled", False)
                and board_key not in node.exhausted_auto_detect_boards
            ):
                node.exhausted_auto_detect_boards.add(board_key)
                auto_dets, auto_cands = run_detector_for_node(node, args.auto_detect_threshold)
                if auto_cands:
                    branch_limit = min(mcts_theorem_top_m, len(auto_cands))
                    for th_rank in range(branch_limit):
                        det_j = auto_dets[th_rank] if th_rank < len(auto_dets) else None
                        cand_j = auto_cands[th_rank]
                        score_j = float(det_j["score"]) if isinstance(det_j, dict) else float(cand_j.get("score", 0.5))
                        pending.append({
                            "kind": "auto_detect",
                            "theorem_rank": th_rank,
                            "raw_weight": max(0.15, score_j),
                            "auto_dets": [det_j] if det_j is not None else [],
                            "auto_cands": [cand_j],
                        })

            for rank, (u, v, prob) in enumerate(peaks):
                if rank > 0 and prob < 1e-4:
                    break
                pending.append({
                    "kind": "click",
                    "rank": rank,
                    "u": u,
                    "v": v,
                    "peak_prob": prob,
                    "raw_weight": max(prob, 1e-4),
                })

            w_sum = sum(float(a["raw_weight"]) for a in pending)
            if w_sum > 0.0:
                for a in pending:
                    a["prior"] = float(a["raw_weight"]) / w_sum
            pending.sort(key=lambda a: float(a.get("prior", 0.0)), reverse=True)

            g_eval = node.goal_evaluation or {}
            g_sat = int(g_eval.get("satisfiedCount", 0)) if isinstance(g_eval, dict) else 0
            g_tot = int(g_eval.get("totalCount", 0)) if isinstance(g_eval, dict) else 0
            goal_ratio = (g_sat / g_tot) if g_tot > 0 else 0.0
            if use_value_head and val_pred is not None:
                leaf_val = val_pred if g_tot == 0 else (0.75 * val_pred + 0.25 * goal_ratio)
            else:
                new_rel = max(0, node.relation_count - int(initial_state["relationCount"]))
                new_sh = max(0, node.shape_count - int(initial_state["shapeCount"]))
                top_p = peaks[0][2] if peaks else 0.0
                leaf_val = min(
                    0.95,
                    0.60 * goal_ratio
                    + 0.15 * min(1.0, new_rel / 4.0)
                    + 0.10 * min(1.0, new_sh / 6.0)
                    + 0.10 * top_p,
                )

            node.value_pred = val_pred
            node.leaf_value = float(leaf_val)
            node.pending_actions = pending
            if node.trace and val_pred is not None:
                node.trace[-1]["value_pred"] = round(val_pred, 4)
            if not pending or node.depth >= effective_max_steps:
                node.terminal = True
            return float(leaf_val)

        def backpropagate(path: list[MctsNode], val: float) -> None:
            for n in path:
                n.visits += 1
                n.value_sum += val

        def refresh_terminal(start_node: MctsNode) -> None:
            cur: MctsNode | None = start_node
            while cur is not None:
                has_pending = bool(cur.pending_actions) and cur.depth < effective_max_steps
                has_live_child = any(not c.terminal for c in cur.children)
                if not has_pending and not has_live_child:
                    cur.terminal = True
                else:
                    break
                cur = cur.parent

        def is_better_mcts(a: MctsNode, b: MctsNode) -> bool:
            a_sat = int((a.goal_evaluation or {}).get("satisfiedCount", 0))
            b_sat = int((b.goal_evaluation or {}).get("satisfiedCount", 0))
            if a_sat != b_sat:
                return a_sat > b_sat
            return a.leaf_value > b.leaf_value

        t0 = time.perf_counter()
        root_val = evaluate_mcts_node(root_node)
        backpropagate([root_node], root_val)
        best_overall: MctsNode | None = None
        proved_node: MctsNode | None = None
        expansions = 0
        stop_reason = "max_expansions"
        monitor_logs: list[str] = []
        c_puct = float(args.mcts_c_puct)
        mcts_time_limit_sec = max(0.0, float(getattr(args, "mcts_time_limit_sec", 0.0)))
        max_simulations = max(1, int(effective_max_expansions) * 4)

        for _sim in range(max_simulations):
            if proved_node is not None:
                break
            if expansions >= effective_max_expansions:
                stop_reason = "max_expansions"
                break
            if mcts_time_limit_sec > 0.0 and expansions > 0 and (time.perf_counter() - t0) >= mcts_time_limit_sec:
                stop_reason = "time_limit"
                break
            if root_node.terminal:
                stop_reason = "mcts_exhausted"
                break

            node = root_node
            path: list[MctsNode] = [root_node]
            ancestor_hashes: set[str] = {root_node.curr_hash}

            while True:
                if node.depth >= effective_max_steps:
                    node.terminal = True
                    backpropagate(path, node.leaf_value)
                    refresh_terminal(node)
                    break

                sqrt_n = math.sqrt(max(1, node.visits))
                q_parent = node.value_sum / max(1, node.visits)
                q_fpu = max(0.0, q_parent - 0.15)

                best_child: MctsNode | None = None
                best_child_puct = -math.inf
                for ch in node.children:
                    if ch.terminal:
                        continue
                    q_c = ch.value_sum / max(1, ch.visits)
                    u_c = q_c + c_puct * ch.prior * sqrt_n / (1.0 + ch.visits)
                    if u_c > best_child_puct:
                        best_child_puct = u_c
                        best_child = ch

                pending_puct = -math.inf
                if node.pending_actions:
                    pending_puct = q_fpu + c_puct * float(node.pending_actions[0]["prior"]) * sqrt_n

                if best_child is None and not node.pending_actions:
                    node.terminal = True
                    refresh_terminal(node)
                    break

                if best_child is not None and best_child_puct >= pending_puct:
                    node = best_child
                    path.append(node)
                    ancestor_hashes.add(node.curr_hash)
                    continue

                assert node.pending_actions
                act_spec = node.pending_actions.pop(0)
                expansions += 1

                child_event_idx: int | None = None
                child_action_meta: dict[str, Any] = {}
                click_res_applied = False

                if act_spec["kind"] == "auto_detect":
                    th_rank = int(act_spec.get("theorem_rank", 0))
                    auto_dets = list(act_spec.get("auto_dets") or [])
                    auto_cands = list(act_spec.get("auto_cands") or [])
                    det0 = auto_dets[0] if auto_dets else None
                    cand0 = auto_cands[0] if auto_cands else None
                    ipc_cands = prepare_candidates_for_ipc(auto_cands)
                    auto_action = {
                        "kind": "submit_candidates",
                        "candidates": ipc_cands,
                        "options": {"disableOnEmpty": False},
                    }
                    child_actions = list(node.actions) + [auto_action]
                    rep = page.evaluate(
                        "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                        child_actions,
                    )
                    sub_res = rep.get("lastSubmitResult") or {}
                    accepted_flag = bool(sub_res.get("accepted"))
                    sel_file = str(sub_res.get("selectedTheoremFile") or (cand0.get("theoremFile") if isinstance(cand0, dict) else ""))
                    child_event_idx = record_theorem_event(
                        parent_node=node,
                        trigger="auto_detect",
                        theorem_rank=th_rank,
                        det=det0,
                        cand=cand0,
                        accepted=accepted_flag,
                        selected_file=sel_file,
                    )
                    if not accepted_flag:
                        backpropagate(path, 0.05)
                        refresh_terminal(node)
                        break
                    top_score = float(det0["score"]) if isinstance(det0, dict) else 0.5
                    sel_name = Path(sel_file).stem if sel_file else ""
                    g_eval = rep.get("goalEvaluation") or {}
                    tr_entry = {
                        "step": node.depth,
                        "u": None,
                        "v": None,
                        "rank_used": None,
                        "peak_prob": round(top_score, 5),
                        "ok": True,
                        "action_kind": "auto_theorem_detect",
                        "mode": sub_res.get("mode", "theorem_matching"),
                        "theorem_applied": False,
                        "theorem_rank": th_rank,
                        "detected_candidates": auto_dets,
                        "theorem_detect": sub_res,
                        "message": f"auto-detected#{th_rank + 1}: {sel_name}",
                        "goal_satisfied": int(g_eval.get("satisfiedCount", 0)) if isinstance(g_eval, dict) else 0,
                        "goal_total": int(g_eval.get("totalCount", 0)) if isinstance(g_eval, dict) else 0,
                    }
                    last_kind = "auto_theorem_detect"
                    child_action_meta = {
                        "kind": "auto_detect",
                        "u": None,
                        "v": None,
                        "rank": None,
                        "action_kind": last_kind,
                        "theorem_file": sel_file or None,
                        "theorem_rank": th_rank,
                        "event_index": child_event_idx,
                    }
                elif act_spec["kind"] == "theorem_icon_branch":
                    u = float(act_spec["u"])
                    v = float(act_spec["v"])
                    rank = int(act_spec["rank"])
                    peak_prob = float(act_spec["peak_prob"])
                    th_rank = int(act_spec.get("theorem_rank", 1))
                    det_j = act_spec.get("det")
                    cand_j = act_spec["cand"]
                    click_action = {"kind": "click", "u": round(u, 5), "v": round(v, 5)}
                    ipc_cands = prepare_candidates_for_ipc([cand_j])
                    submit_action = {"kind": "submit_candidates", "candidates": ipc_cands}
                    child_actions = list(node.actions) + [click_action, submit_action]
                    rep = page.evaluate(
                        "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                        child_actions,
                    )
                    click_res = rep.get("lastClickResult") or {}
                    th_detect_res = rep.get("lastSubmitResult") or {}
                    accepted_flag = bool(th_detect_res.get("accepted"))
                    sel_file = str(th_detect_res.get("selectedTheoremFile") or cand_j.get("theoremFile", ""))
                    child_event_idx = record_theorem_event(
                        parent_node=node,
                        trigger="theorem_icon",
                        theorem_rank=th_rank,
                        det=det_j,
                        cand=cand_j,
                        accepted=accepted_flag,
                        selected_file=sel_file,
                    )
                    if not accepted_flag:
                        backpropagate(path, 0.05)
                        refresh_terminal(node)
                        break
                    g_eval = rep.get("goalEvaluation") or {}
                    tr_entry = {
                        "step": node.depth,
                        "u": round(u, 4),
                        "v": round(v, 4),
                        "rank_used": rank,
                        "peak_prob": round(peak_prob, 5),
                        "ok": True,
                        "action_kind": "theorem_icon_branch",
                        "mode": str(rep["capture"]["mode"]),
                        "theorem_applied": False,
                        "theorem_rank": th_rank,
                        "detected_candidates": [det_j] if det_j is not None else None,
                        "theorem_detect": th_detect_res,
                        "message": f"theorem-branch#{th_rank + 1}: {Path(sel_file).stem if sel_file else ''}",
                        "goal_satisfied": int(g_eval.get("satisfiedCount", 0)) if isinstance(g_eval, dict) else 0,
                        "goal_total": int(g_eval.get("totalCount", 0)) if isinstance(g_eval, dict) else 0,
                    }
                    last_kind = "theorem_icon_branch"
                    child_action_meta = {
                        "kind": "theorem_icon_branch",
                        "u": round(u, 5),
                        "v": round(v, 5),
                        "rank": rank,
                        "action_kind": last_kind,
                        "theorem_file": sel_file or None,
                        "theorem_rank": th_rank,
                        "event_index": child_event_idx,
                    }
                else:
                    u = float(act_spec["u"])
                    v = float(act_spec["v"])
                    rank = int(act_spec["rank"])
                    peak_prob = float(act_spec["peak_prob"])
                    click_action = {"kind": "click", "u": round(u, 5), "v": round(v, 5)}
                    child_actions = list(node.actions) + [click_action]
                    rep = page.evaluate(
                        "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                        child_actions,
                    )
                    click_res = rep.get("lastClickResult") or {}
                    click_res_applied = bool(click_res.get("theoremApplied", False))
                    raw_dets: list[dict[str, Any]] | None = None
                    th_detect_res: dict[str, Any] | None = None
                    sel_file_for_meta: str | None = None
                    th_rank_for_meta: int | None = None
                    if click_res.get("requestTheoremDetect"):
                        if detector_model is not None:
                            raw_dets, raw_cands = run_detector_for_node(node, args.detector_threshold)
                        elif args.oracle_theorem_detect:
                            raw_cands = oracle_candidates
                        else:
                            raw_cands = []
                        primary_cands = raw_cands[:1] if (mcts_theorem_top_m > 1 and raw_cands) else raw_cands
                        det0 = raw_dets[0] if raw_dets else None
                        cand0 = primary_cands[0] if primary_cands else None
                        ipc_cands = prepare_candidates_for_ipc(primary_cands)
                        submit_action = {"kind": "submit_candidates", "candidates": ipc_cands}
                        sub_bundle = page.evaluate(
                            """async (cands) => {
                                const sub = await window.__sakuzuAutomation.submitTheoremCandidates(cands);
                                const cap = window.__sakuzuAutomation.captureAiWorkspace();
                                const st = window.__sakuzuAutomation.getStateSummary();
                                return { sub, cap, st };
                            }""",
                            ipc_cands,
                        )
                        th_detect_res = sub_bundle["sub"]
                        child_actions.append(submit_action)
                        rep = {
                            "replayedCount": len(child_actions),
                            "lastClickResult": click_res,
                            "lastSubmitResult": th_detect_res,
                            "capture": sub_bundle["cap"],
                            "goalEvaluation": sub_bundle["cap"].get("goalEvaluation"),
                            "stateSummary": sub_bundle["st"],
                        }
                        sel_file_for_meta = str(
                            (th_detect_res or {}).get("selectedTheoremFile")
                            or (cand0.get("theoremFile") if isinstance(cand0, dict) else "")
                        ) or None
                        th_rank_for_meta = 0
                        if cand0 is not None or det0 is not None:
                            child_event_idx = record_theorem_event(
                                parent_node=node,
                                trigger="theorem_icon",
                                theorem_rank=0,
                                det=det0,
                                cand=cand0,
                                accepted=bool((th_detect_res or {}).get("accepted")),
                                selected_file=sel_file_for_meta,
                            )

                        # Step AZ-2: 上位 2..M 件目の定理候補を独立した MCTS 分岐枝として親ノードへ追加
                        if mcts_theorem_top_m > 1 and len(raw_cands) > 1 and node.pending_actions is not None:
                            base_score = max(
                                1e-4,
                                float(det0["score"]) if isinstance(det0, dict) else float(cand0.get("score", 1.0) if isinstance(cand0, dict) else 1.0),
                            )
                            base_prior = float(act_spec.get("prior", 0.1))
                            for th_rank in range(1, min(mcts_theorem_top_m, len(raw_cands))):
                                det_j = raw_dets[th_rank] if (raw_dets and th_rank < len(raw_dets)) else None
                                cand_j = raw_cands[th_rank]
                                score_j = float(det_j["score"]) if isinstance(det_j, dict) else float(cand_j.get("score", 0.5))
                                branch_prior = max(1e-4, base_prior * min(1.0, score_j / base_score))
                                node.pending_actions.append({
                                    "kind": "theorem_icon_branch",
                                    "u": u,
                                    "v": v,
                                    "rank": rank,
                                    "peak_prob": peak_prob,
                                    "theorem_rank": th_rank,
                                    "det": det_j,
                                    "cand": cand_j,
                                    "raw_weight": branch_prior,
                                    "prior": branch_prior,
                                })
                            node.pending_actions.sort(key=lambda a: float(a.get("prior", 0.0)), reverse=True)

                    g_eval = rep.get("goalEvaluation") or {}
                    tr_entry = {
                        "step": node.depth,
                        "u": round(u, 4),
                        "v": round(v, 4),
                        "rank_used": rank,
                        "peak_prob": round(peak_prob, 5),
                        "ok": bool(click_res.get("ok", False)),
                        "action_kind": str(click_res.get("actionKind", "miss")),
                        "mode": str(rep["capture"]["mode"]),
                        "theorem_applied": click_res_applied,
                        "detected_candidates": raw_dets,
                        "theorem_detect": th_detect_res,
                        "message": click_res.get("message"),
                        "goal_satisfied": int(g_eval.get("satisfiedCount", 0)) if isinstance(g_eval, dict) else 0,
                        "goal_total": int(g_eval.get("totalCount", 0)) if isinstance(g_eval, dict) else 0,
                    }
                    last_kind = str(click_res.get("actionKind", "miss"))
                    child_action_meta = {
                        "kind": "click",
                        "u": round(u, 5),
                        "v": round(v, 5),
                        "rank": rank,
                        "action_kind": last_kind,
                        "theorem_file": sel_file_for_meta,
                        "theorem_rank": th_rank_for_meta,
                        "event_index": child_event_idx,
                    }

                cap = rep["capture"]
                c_bytes = decode_data_url_png(cap["currDataUrl"])
                g_bytes = decode_data_url_png(cap["goalDataUrl"])
                c_hash = hashlib.sha256(c_bytes).hexdigest()
                g_eval = rep.get("goalEvaluation") or cap.get("goalEvaluation") or node.goal_evaluation
                st = rep.get("stateSummary") or {}
                sh_cnt = int(st.get("shapeCount", node.shape_count))
                rel_cnt = int(st.get("relationCount", node.relation_count))
                stmt_cnt = int(st.get("statementCount", node.statement_count))

                child = MctsNode(
                    actions=child_actions,
                    trace=node.trace + [tr_entry],
                    curr_bytes=c_bytes,
                    goal_bytes=g_bytes,
                    curr_hash=c_hash,
                    mode=str(cap["mode"]),
                    cap_meta={
                        "layout": (cap.get("render") or {}).get("layout") or {},
                        "progress": (cap.get("render") or {}).get("progress") or {},
                        "theoremDetectDisabled": bool(cap.get("theoremDetectDisabled", False)),
                    },
                    goal_evaluation=g_eval,
                    shape_count=sh_cnt,
                    relation_count=rel_cnt,
                    statement_count=stmt_cnt,
                    depth=node.depth + 1,
                    parent=node,
                    prior=float(act_spec["prior"]),
                    last_action_kind=last_kind,
                    exhausted_auto_detect_boards=set(node.exhausted_auto_detect_boards),
                    action_meta=child_action_meta,
                    theorem_event_index=child_event_idx,
                )
                if child_event_idx is not None:
                    event_nodes.append((child_event_idx, child))
                if click_res_applied:
                    anc: MctsNode | None = node
                    while anc is not None:
                        if anc.theorem_event_index is not None:
                            theorem_search_events[anc.theorem_event_index]["theorem_applied"] = True
                            break
                        anc = anc.parent

                if isinstance(g_eval, dict) and g_eval.get("completed"):
                    child.leaf_value = 1.0
                    node.children.append(child)
                    proved_node = child
                    best_overall = child
                    stop_reason = "proved"
                    backpropagate(path + [child], 1.0)
                    break

                no_change = (
                    child.curr_hash == node.curr_hash
                    and child.mode == node.mode
                    and child.shape_count == node.shape_count
                    and child.relation_count == node.relation_count
                )
                if no_change or child.curr_hash in ancestor_hashes:
                    backpropagate(path, 0.05)
                    refresh_terminal(node)
                    break

                node.children.append(child)
                child_val = evaluate_mcts_node(child)
                backpropagate(path + [child], child_val)
                if best_overall is None or is_better_mcts(child, best_overall):
                    best_overall = child
                refresh_terminal(child)

                if args.headed and (expansions % 5 == 0 or expansions == 1):
                    c_sat = int((child.goal_evaluation or {}).get("satisfiedCount", 0))
                    c_tot = int((child.goal_evaluation or {}).get("totalCount", 0))
                    v_str = f" V={child.value_pred:.2f}" if child.value_pred is not None else ""
                    monitor_logs.append(
                        f"Exp {expansions:03d}/{args.max_expansions} d={child.depth:02d} | "
                        f"leaf={child.leaf_value:.2f}{v_str} goal={c_sat}/{c_tot} ({last_kind})"
                    )
                    update_headed_monitor(
                        page,
                        left_data_url=encode_png_data_url(child.curr_bytes),
                        right_data_url=encode_png_data_url(child.goal_bytes),
                        left_caption=f"MCTS Leaf — exp={expansions}, depth={child.depth} (leaf={child.leaf_value:.2f}{v_str})",
                        status_text=f"MCTS | exp={expansions}/{args.max_expansions} | depth={child.depth} | goal={c_sat}/{c_tot}{v_str}",
                        log_lines=monitor_logs,
                    )
                    if step_delay_ms > 0:
                        page.wait_for_timeout(step_delay_ms * 0.35)
                break

        chosen = proved_node if proved_node is not None else (best_overall if best_overall is not None else root_node)
        if save_images:
            (images_dir / "goal_0000.png").write_bytes(chosen.goal_bytes)
            (images_dir / "final_mcts.png").write_bytes(chosen.curr_bytes)

        if args.headed:
            update_headed_monitor(
                page,
                left_data_url=encode_png_data_url(chosen.curr_bytes),
                right_data_url=encode_png_data_url(chosen.goal_bytes),
                left_caption=f"MCTS Finished ({stop_reason}, exp={expansions})",
                status_text=f"DONE | proved={stop_reason == 'proved'} | steps={len(chosen.trace)} | exp={expansions}",
                log_lines=monitor_logs + [f"=== Finished: stop={stop_reason}, proved={stop_reason == 'proved'}, exp={expansions} ==="],
            )
            page.wait_for_timeout(1200 if not is_batch else 600)

        saved_replay_actions = slim_replay_actions(chosen.actions)

        # Step AZ-2: 選択経路上の各ノードから MCTS 訪問分布 π_MCTS と定理イベント統計を確定する
        chosen_path: list[MctsNode] = []
        cur_p: MctsNode | None = chosen
        while cur_p is not None:
            chosen_path.append(cur_p)
            cur_p = cur_p.parent
        chosen_path.reverse()
        chosen_node_ids = {id(n) for n in chosen_path}

        for ev_idx, ev_node in event_nodes:
            ev = theorem_search_events[ev_idx]
            ev["visits"] = int(ev_node.visits)
            ev["q_value"] = round(ev_node.value_sum / max(1, ev_node.visits), 5)
            if stop_reason == "proved" and id(ev_node) in chosen_node_ids:
                ev["led_to_proof"] = True

        mcts_policy_trace: list[dict[str, Any]] = []
        for step_idx in range(max(0, len(chosen_path) - 1)):
            p_node = chosen_path[step_idx]
            c_node = chosen_path[step_idx + 1]
            if not p_node.children:
                continue
            if mcts_policy_temp <= 1e-3:
                max_v = max(ch.visits for ch in p_node.children)
                raw_ws = [1.0 if ch.visits == max_v else 0.0 for ch in p_node.children]
            else:
                inv_tau = 1.0 / mcts_policy_temp
                raw_ws = [float(max(1, ch.visits)) ** inv_tau for ch in p_node.children]
            w_tot = sum(raw_ws) or 1.0

            cand_entries: list[dict[str, Any]] = []
            chosen_child_idx = -1
            for ch_i, (ch, w_val) in enumerate(zip(p_node.children, raw_ws)):
                is_ch = ch is c_node
                if is_ch:
                    chosen_child_idx = ch_i
                am = ch.action_meta or {}
                cand_entries.append({
                    "kind": str(am.get("kind", "click")),
                    "u": am.get("u"),
                    "v": am.get("v"),
                    "rank": am.get("rank"),
                    "visits": int(ch.visits),
                    "visit_prob": round(w_val / w_tot, 6),
                    "q_value": round(ch.value_sum / max(1, ch.visits), 5),
                    "prior": round(float(ch.prior), 6),
                    "action_kind": str(am.get("action_kind", ch.last_action_kind or "")),
                    "theorem_file": am.get("theorem_file"),
                    "theorem_rank": am.get("theorem_rank"),
                    "is_chosen": is_ch,
                })
            mcts_policy_trace.append({
                "step": step_idx,
                "depth": int(p_node.depth),
                "mode": p_node.mode,
                "curr_hash": p_node.curr_hash,
                "prefix_action_count": len(p_node.actions),
                "parent_visits": int(p_node.visits),
                "parent_q": round(p_node.value_sum / max(1, p_node.visits), 5),
                "temperature": mcts_policy_temp,
                "chosen_child_index": chosen_child_idx,
                "candidates": cand_entries,
            })

        elapsed = time.perf_counter() - t0
        summary = {
            "theorem": drawing_path.stem,
            "relative_path": rel_posix,
            "source_drawing_path": str(drawing_path),
            "arch": "PureClickGeometryNet+TheoremDetectorNet" if detector_model is not None else "PureClickGeometryNet",
            "detector_mode": detector_mode,
            "auto_theorem_detect": bool(args.auto_theorem_detect),
            "auto_detect_threshold": float(args.auto_detect_threshold),
            "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
            "search_mode": "mcts",
            "use_value_head": use_value_head,
            "value_weight": float(args.value_weight),
            "mcts_c_puct": c_puct,
            "mcts_theorem_top_m": mcts_theorem_top_m,
            "mcts_policy_temperature": mcts_policy_temp,
            "mcts_time_limit_sec": mcts_time_limit_sec,
            "mcts_tt_stats": tt_stats,
            "root_value_pred": round(root_node.value_pred, 4) if root_node.value_pred is not None else None,
            "final_value_pred": round(chosen.value_pred, 4) if chosen.value_pred is not None else None,
            "beam_width": 1,
            "branch_k": int(args.branch_k),
            "expansions": expansions,
            "stop_reason": stop_reason,
            "proved": stop_reason == "proved",
            "steps": len(chosen.trace),
            "elapsed_sec": round(elapsed, 3),
            "goal_evaluation": chosen.goal_evaluation,
            "new_shapes": chosen.shape_count - int(initial_state["shapeCount"]),
            "new_relations": chosen.relation_count - int(initial_state["relationCount"]),
            "new_statements": chosen.statement_count - int(initial_state["statementCount"]),
            "error": None,
            "backplay": backplay["meta"] if backplay is not None else None,
            "replay_actions": saved_replay_actions,
            "mcts_policy_trace": mcts_policy_trace,
            "theorem_search_events": theorem_search_events,
            "trace": chosen.trace,
        }
        (out_dir / "eval_result.json").write_text(
            json.dumps(summary, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        return summary

    def eval_one_rollout(page: Any, drawing_path: Path, idx: int, total: int) -> dict[str, Any]:
        """
        Phase 5C-3: 1問題に対して温度付き Top-K NMS ピークサンプリングで G 本のロールアウトを実行し、
        GRPO 学習用の rollout_group.json（行動セル・old_log_prob・報酬・curr/goal PNG）を保存する。
        """
        t0 = time.perf_counter()
        out_dir = _resolve_out_dir(drawing_path)
        rollout_img_dir = out_dir / "rollout_images"
        rollout_img_dir.mkdir(parents=True, exist_ok=True)

        drawing_json = json.loads(drawing_path.read_text(encoding="utf-8"))
        cur_input_root, rel_posix = get_drawing_meta(drawing_path)
        backplay = resolve_backplay_setup(
            drawing_path,
            cur_input_root,
            trace_dir=backplay_trace_dir,
            trace_index=backplay_index,
            default_remaining_clicks=backplay_default_remaining,
            plan_map=backplay_plan_map,
            drawings_root=drawings_root,
            theorem_json_cache=theorem_json_cache,
            default_max_steps=int(args.max_steps),
            auto_max_steps=backplay_auto_max_steps,
            default_max_expansions=int(args.max_expansions),
        )
        effective_max_steps = backplay["effective_max_steps"] if backplay is not None else int(args.max_steps)
        effective_max_expansions = backplay["effective_max_expansions"] if backplay is not None else int(args.max_expansions)
        oracle_theorems = extract_oracle_theorems(drawing_json)
        group_size = max(1, int(getattr(args, "rollout_group_size", 8)))
        temperature = max(0.05, float(getattr(args, "rollout_temperature", 0.8)))
        top_k = max(1, int(getattr(args, "rollout_top_k", 6)))
        step_penalty = float(getattr(args, "rollout_step_penalty", 0.08))
        base_seed = int(getattr(args, "seed", 42))
        rng = random.Random(base_seed + idx * 1009)

        goal_png_saved = False
        goal_rel_path = "rollout_images/goal.png"
        rollouts: list[dict[str, Any]] = []
        best_rollout: dict[str, Any] | None = None
        total_expansions = 0

        for r_idx in range(group_size):
            r_t0 = time.perf_counter()
            if backplay is not None:
                page.evaluate("() => window.__sakuzuAutomation.reset()")
                init_res = page.evaluate(
                    "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
                    drawing_json,
                )
                initial_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
                init_ge = init_res.get("goalEvaluation") or {}
                if backplay["prefix_actions_ipc"]:
                    bp_rep = page.evaluate(
                        "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                        backplay["prefix_actions_ipc"],
                    )
                    initial_state = bp_rep["stateSummary"]
                    init_ge = bp_rep.get("goalEvaluation") or {}
            else:
                init_res = page.evaluate(
                    "async (arg) => await window.__sakuzuAutomation.startAiSession(arg.data, arg.opts)",
                    {
                        "data": drawing_json,
                        "opts": {
                            "drawingsRoot": args.drawings_root,
                            "oracleTheoremFiles": oracle_theorems if detector_model is None and args.oracle_theorem_detect else [],
                        },
                    },
                )
                initial_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
                init_ge = init_res.get("goalEvaluation") or {}
            init_sat = int(init_ge.get("satisfiedCount", 0)) if isinstance(init_ge, dict) else 0
            init_tot = int(init_ge.get("totalCount", 0)) if isinstance(init_ge, dict) else 0
            init_ratio = (init_sat / init_tot) if init_tot > 0 else 0.0

            goal_eval = init_ge
            stop_reason = "max_steps"
            bad_events = 0
            steps_data: list[dict[str, Any]] = []
            applied_theorem_keys: set[str] = set()
            rejected_theorem_keys: set[str] = set()
            exhausted_auto_detect_boards: set[str] = set()
            last_action_kind = ""
            prev_curr_hash: str | None = None
            same_state_streak = 0

            for step_i in range(effective_max_steps):
                cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
                curr_bytes = decode_data_url_png(cap["currDataUrl"])
                goal_bytes = decode_data_url_png(cap["goalDataUrl"])
                if not goal_png_saved:
                    (out_dir / goal_rel_path).write_bytes(goal_bytes)
                    goal_png_saved = True

                curr_hash = hashlib.md5(curr_bytes).hexdigest()
                if prev_curr_hash is not None and curr_hash == prev_curr_hash:
                    same_state_streak += 1
                    if same_state_streak >= 6:
                        stop_reason = "stalled"
                        break
                else:
                    same_state_streak = 0
                prev_curr_hash = curr_hash

                # --auto-theorem-detect 処理（Greedy と同一条件）
                if (
                    args.auto_theorem_detect
                    and detector_model is not None
                    and cap["mode"] == "normal"
                    and int(cap.get("selectedCount", 0)) == 0
                    and last_action_kind != "auto_theorem_detect"
                ):
                    board_key = f"{curr_hash}:{len(applied_theorem_keys)}:{len(rejected_theorem_keys)}"
                    if board_key not in exhausted_auto_detect_boards:
                        auto_dets, _ = run_theorem_detector(curr_bytes, goal_bytes)
                        auto_cands = [
                            d for d in auto_dets
                            if float(d["score"]) >= float(args.auto_detect_threshold)
                            and _det_key(d) not in applied_theorem_keys
                            and _det_key(d) not in rejected_theorem_keys
                        ]
                        if auto_cands:
                            auto_res = page.evaluate(
                                "async (cands) => await window.__sakuzuAutomation.enterAiTheoremMatching(cands)",
                                auto_cands,
                            )
                            if auto_res.get("accepted"):
                                last_action_kind = "auto_theorem_detect"
                                continue
                            rejected_theorem_keys.add(_det_key(auto_cands[0]))
                        exhausted_auto_detect_boards.add(board_key)

                curr_t = png_to_tensor(curr_bytes, img_size)
                goal_t = png_to_tensor(goal_bytes, img_size)
                img_pair = torch.cat([curr_t, goal_t], dim=0).unsqueeze(0).to(device)

                with torch.inference_mode(), infer_ctx():
                    if use_value_head:
                        logits, val_logit = model(img_pair, return_value=True)
                        val_pred = float(torch.sigmoid(val_logit.float()).item())
                    else:
                        logits = model(img_pair)
                        val_pred = None
                    flat_logits = logits.float().flatten(1)[0]
                    log_probs = torch.log_softmax(flat_logits, dim=0)
                    hm_probs = torch.exp(log_probs).view(hm_size, hm_size)
                del img_pair, logits

                peaks = extract_nms_peaks(hm_probs, kernel_size=7, max_peaks=max(12, top_k))
                if not peaks:
                    stop_reason = "stalled"
                    break

                # r_idx == 0 は温度低いグリーディ寄り（ベースライン確保）、r_idx >= 1 は温度付き Top-K サンプリング
                cand_peaks = peaks[:top_k]
                if r_idx == 0 and same_state_streak == 0:
                    chosen_idx = 0
                else:
                    peak_logits = []
                    for pu, pv, _ in cand_peaks:
                        gx_c = min(hm_size - 1, max(0, int(round(pu * hm_size - 0.5))))
                        gy_c = min(hm_size - 1, max(0, int(round(pv * hm_size - 0.5))))
                        peak_logits.append(float(flat_logits[gy_c * hm_size + gx_c].item()) / temperature)
                    max_l = max(peak_logits)
                    weights = [math.exp(v - max_l) for v in peak_logits]
                    total_w = sum(weights)
                    pick = rng.random() * total_w
                    acc = 0.0
                    chosen_idx = len(cand_peaks) - 1
                    for ci, w in enumerate(weights):
                        acc += w
                        if pick <= acc:
                            chosen_idx = ci
                            break

                u, v, peak_prob = cand_peaks[chosen_idx]
                gx = min(hm_size - 1, max(0, int(round(u * hm_size - 0.5))))
                gy = min(hm_size - 1, max(0, int(round(v * hm_size - 0.5))))
                action_cell = gy * hm_size + gx
                old_log_prob = float(log_probs[action_cell].item())

                curr_rel = f"rollout_images/r{r_idx:02d}_s{step_i:03d}_curr.png"
                (out_dir / curr_rel).write_bytes(curr_bytes)

                click_res = page.evaluate(
                    "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                    {"u": u, "v": v},
                )
                total_expansions += 1
                last_action_kind = str(click_res.get("actionKind", ""))
                ok_flag = bool(click_res.get("ok", False))

                if click_res.get("requestTheoremDetection"):
                    if detector_model is not None:
                        raw_dets, _ = run_theorem_detector(curr_bytes, goal_bytes)
                        filtered_dets = [
                            d for d in raw_dets
                            if _det_key(d) not in applied_theorem_keys
                            and _det_key(d) not in rejected_theorem_keys
                        ]
                        cands = filtered_dets or raw_dets
                        td_res = page.evaluate(
                            "async (cs) => await window.__sakuzuAutomation.enterAiTheoremMatching(cs)",
                            cands,
                        )
                        if not td_res.get("accepted") and cands:
                            rejected_theorem_keys.add(_det_key(cands[0]))
                    elif args.oracle_theorem_detect:
                        page.evaluate(
                            "async (files) => await window.__sakuzuAutomation.enterAiTheoremMatching("
                            "files.map((f, i) => ({ theorem_file: f, score: 1.0 - i * 0.05 })))",
                            oracle_theorems,
                        )
                elif click_res.get("theoremApplied") and click_res.get("activeTheoremFile"):
                    applied_theorem_keys.add(str(click_res["activeTheoremFile"]))

                goal_eval = click_res.get("goalEvaluation") or goal_eval
                goal_sat = int(goal_eval.get("satisfiedCount", 0)) if isinstance(goal_eval, dict) else 0
                goal_tot = int(goal_eval.get("totalCount", 0)) if isinstance(goal_eval, dict) else 0

                if (not ok_flag) or last_action_kind in ("miss", "cancel"):
                    bad_events += 1

                steps_data.append({
                    "step": step_i,
                    "curr_image": curr_rel,
                    "goal_image": goal_rel_path,
                    "u": round(u, 5),
                    "v": round(v, 5),
                    "gx": gx,
                    "gy": gy,
                    "action_cell": action_cell,
                    "old_log_prob": round(old_log_prob, 6),
                    "peak_rank": chosen_idx,
                    "peak_prob": round(peak_prob, 5),
                    "value_pred": round(val_pred, 4) if val_pred is not None else None,
                    "ok": ok_flag,
                    "action_kind": last_action_kind,
                    "mode": str(click_res.get("mode", "")),
                    "theorem_applied": bool(click_res.get("theoremApplied", False)),
                    "goal_satisfied": goal_sat,
                    "goal_total": goal_tot,
                })

                if isinstance(goal_eval, dict) and goal_eval.get("completed"):
                    stop_reason = "proved"
                    break

            final_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
            final_sat = int(goal_eval.get("satisfiedCount", 0)) if isinstance(goal_eval, dict) else 0
            final_tot = int(goal_eval.get("totalCount", 0)) if isinstance(goal_eval, dict) else 0
            final_ratio = (final_sat / final_tot) if final_tot > 0 else (1.0 if stop_reason == "proved" else 0.0)
            proved_flag = stop_reason == "proved"
            reward_info = compute_rollout_reward(
                proved=proved_flag,
                steps=len(steps_data),
                max_steps=effective_max_steps,
                initial_goal_ratio=init_ratio,
                final_goal_ratio=final_ratio,
                bad_event_count=bad_events,
                step_penalty=step_penalty,
            )

            r_entry = {
                "rollout_index": r_idx,
                "proved": proved_flag,
                "stop_reason": stop_reason,
                "steps": len(steps_data),
                "bad_events": bad_events,
                "reward": reward_info["total"],
                "reward_breakdown": reward_info,
                "elapsed_sec": round(time.perf_counter() - r_t0, 3),
                "new_shapes": int(final_state["shapeCount"]) - int(initial_state["shapeCount"]),
                "new_relations": int(final_state["relationCount"]) - int(initial_state["relationCount"]),
                "new_statements": int(final_state["statementCount"]) - int(initial_state["statementCount"]),
                "goal_evaluation": goal_eval,
                "trajectory": steps_data,
            }
            rollouts.append(r_entry)
            if best_rollout is None or (r_entry["proved"], r_entry["reward"]) > (best_rollout["proved"], best_rollout["reward"]):
                best_rollout = r_entry

        assert best_rollout is not None
        elapsed = time.perf_counter() - t0
        rewards = [float(r["reward"]) for r in rollouts]
        proved_cnt_grp = sum(1 for r in rollouts if r["proved"])
        mean_r = sum(rewards) / max(1, len(rewards))
        std_r = math.sqrt(sum((x - mean_r) ** 2 for x in rewards) / max(1, len(rewards)))

        group_data = {
            "theorem": drawing_path.stem,
            "relative_path": rel_posix,
            "source_drawing_path": str(drawing_path),
            "checkpoint": str(args.checkpoint),
            "img_size": img_size,
            "hm_size": hm_size,
            "group_size": len(rollouts),
            "proved_rollouts": proved_cnt_grp,
            "mean_reward": round(mean_r, 5),
            "std_reward": round(std_r, 5),
            "temperature": temperature,
            "top_k": top_k,
            "max_steps": effective_max_steps,
            "backplay": backplay["meta"] if backplay is not None else None,
            "elapsed_sec": round(elapsed, 3),
            "rollouts": rollouts,
        }
        (out_dir / "rollout_group.json").write_text(
            json.dumps(group_data, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

        summary = {
            "theorem": drawing_path.stem,
            "relative_path": rel_posix,
            "source_drawing_path": str(drawing_path),
            "arch": "PureClickGeometryNet+TheoremDetectorNet" if detector_model is not None else "PureClickGeometryNet",
            "detector_mode": detector_mode,
            "auto_theorem_detect": bool(args.auto_theorem_detect),
            "auto_detect_threshold": float(args.auto_detect_threshold),
            "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
            "search_mode": "rollout",
            "use_value_head": use_value_head,
            "value_weight": float(args.value_weight),
            "beam_width": 1,
            "branch_k": top_k,
            "expansions": total_expansions,
            "rollout_group_size": len(rollouts),
            "proved_rollouts": proved_cnt_grp,
            "mean_reward": round(mean_r, 5),
            "std_reward": round(std_r, 5),
            "stop_reason": best_rollout["stop_reason"],
            "proved": bool(best_rollout["proved"]),
            "steps": int(best_rollout["steps"]),
            "elapsed_sec": round(elapsed, 3),
            "goal_evaluation": best_rollout["goal_evaluation"],
            "new_shapes": int(best_rollout["new_shapes"]),
            "new_relations": int(best_rollout["new_relations"]),
            "new_statements": int(best_rollout["new_statements"]),
            "error": None,
            "backplay": backplay["meta"] if backplay is not None else None,
            "rollout_group_file": str((out_dir / "rollout_group.json").relative_to(Path(args.output)).as_posix()),
            "trace": [],
        }
        (out_dir / "eval_result.json").write_text(
            json.dumps(summary, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        return summary

    batch_t0 = time.perf_counter()
    batch_rows: list[dict[str, Any]] = []
    worker_indexed_rows: list[tuple[int, dict[str, Any]]] = []
    worker_indexed_rollouts: list[tuple[int, dict[str, Any]]] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=not args.headed)
        context = browser.new_context(viewport={"width": 1280, "height": 840}, device_scale_factor=1)
        page = context.new_page()
        page.goto(args.url, wait_until="networkidle")
        page.wait_for_function("() => document.documentElement.dataset.sakuzuReady === 'true'")

        total_n = len(indexed_files)
        raw_search_mode = str(getattr(args, "search_mode", "auto"))
        if raw_search_mode == "auto":
            resolved_search_mode = "beam" if int(args.beam_width) > 1 else "greedy"
        else:
            resolved_search_mode = raw_search_mode
        use_search = resolved_search_mode in ("beam", "mcts", "rollout")
        w_prefix = f"[W{_worker_id}] " if _worker_id is not None else ""
        for local_idx, (orig_idx, jf) in enumerate(indexed_files):
            try:
                if resolved_search_mode == "rollout":
                    res = eval_one_rollout(page, jf, orig_idx, total_n)
                elif resolved_search_mode == "mcts":
                    res = eval_one_mcts(page, jf, local_idx, total_n)
                elif resolved_search_mode == "beam":
                    res = eval_one_beam(page, jf, local_idx, total_n)
                else:
                    res = eval_one(page, jf, local_idx, total_n)
            except Exception as exc:
                _err_root, err_rel_posix = get_drawing_meta(jf)
                res = {
                    "theorem": jf.stem,
                    "relative_path": err_rel_posix,
                    "proved": False,
                    "stop_reason": "error",
                    "steps": 0,
                    "expansions": 0,
                    "elapsed_sec": 0.0,
                    "goal_evaluation": None,
                    "new_shapes": 0,
                    "new_relations": 0,
                    "new_statements": 0,
                    "error": str(exc),
                }
            mark = "OK" if res["proved"] else ("ER" if res.get("error") else "--")
            exp_suffix = f" exp={res.get('expansions', 0):3d}" if use_search else ""
            rollout_suffix = (
                f" grp={res.get('proved_rollouts', 0)}/{res.get('rollout_group_size', 0)} R={res.get('mean_reward', 0.0):.2f}"
                if resolved_search_mode == "rollout"
                else ""
            )
            if is_batch:
                err_suffix = f" | err={str(res.get('error', ''))[:140]}" if res.get("error") else ""
                print(
                    f"{w_prefix}[{local_idx + 1:02d}/{total_n:02d}] [{mark}] {res['theorem']} | "
                    f"steps={res['steps']:2d}{exp_suffix}{rollout_suffix} stop={res['stop_reason']} "
                    f"+{res['new_shapes']}s +{res['new_relations']}r ({res['elapsed_sec']:.1f}s){err_suffix}",
                    flush=True,
                )
            else:
                print(
                    f"Done: theorem={res['theorem']} mode={detector_mode} search={resolved_search_mode} "
                    f"stop={res['stop_reason']} proved={res['proved']} steps={res['steps']}{exp_suffix}{rollout_suffix} "
                    f"new_shapes=+{res['new_shapes']} new_relations=+{res['new_relations']}",
                    flush=True,
                )
            ge = res.get("goal_evaluation") or {}
            row_entry = {
                "theorem": res["theorem"],
                "relative_path": res["relative_path"],
                "proved": bool(res["proved"]),
                "stop_reason": res["stop_reason"],
                "steps": int(res["steps"]),
                "expansions": int(res.get("expansions", res["steps"])),
                "elapsed_sec": float(res["elapsed_sec"]),
                "new_shapes": int(res["new_shapes"]),
                "new_relations": int(res["new_relations"]),
                "goal_satisfied": ge.get("satisfiedCount") if isinstance(ge, dict) else None,
                "goal_total": ge.get("totalCount") if isinstance(ge, dict) else None,
                "final_value_pred": res.get("final_value_pred"),
                "backplay": res.get("backplay"),
                "error": res.get("error"),
            }
            batch_rows.append(row_entry)
            worker_indexed_rows.append((orig_idx, row_entry))
            if device.type == "cuda":
                torch.cuda.empty_cache()
            if resolved_search_mode == "rollout" and res.get("rollout_group_file"):
                worker_indexed_rollouts.append((orig_idx, {
                    "theorem": res["theorem"],
                    "relative_path": res["relative_path"],
                    "rollout_group_file": res["rollout_group_file"],
                    "group_size": int(res.get("rollout_group_size", 0)),
                    "proved_rollouts": int(res.get("proved_rollouts", 0)),
                    "mean_reward": float(res.get("mean_reward", 0.0)),
                    "std_reward": float(res.get("std_reward", 0.0)),
                }))

        browser.close()

    if is_worker:
        return {
            "rows": worker_indexed_rows,
            "rollout_groups": worker_indexed_rollouts,
            "meta": {
                "detector_mode": detector_mode,
                "use_value_head": use_value_head,
            },
        }

    if is_batch:
        batch_elapsed = time.perf_counter() - batch_t0
        proved_cnt = sum(1 for r in batch_rows if r["proved"])
        batch_summary = {
            "total": len(batch_rows),
            "proved_count": proved_cnt,
            "proved_rate": round(proved_cnt / max(1, len(batch_rows)), 4),
            "elapsed_sec": round(batch_elapsed, 2),
            "workers": 1,
            "detector_mode": detector_mode,
            "auto_theorem_detect": bool(args.auto_theorem_detect),
            "auto_detect_threshold": float(args.auto_detect_threshold),
            "search_mode": resolved_search_mode,
            "use_value_head": use_value_head,
            "value_weight": float(args.value_weight),
            "mcts_c_puct": float(args.mcts_c_puct),
            "mcts_theorem_top_m": int(getattr(args, "mcts_theorem_top_m", 3)),
            "mcts_policy_temperature": float(getattr(args, "mcts_policy_temperature", 1.0)),
            "mcts_time_limit_sec": float(getattr(args, "mcts_time_limit_sec", 0.0)),
            "beam_width": int(args.beam_width),
            "branch_k": int(args.branch_k),
            "max_expansions": int(args.max_expansions),
            "checkpoint": str(args.checkpoint),
            "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
            "backplay_trace_dir": str(args.backplay_trace_dir) if getattr(args, "backplay_trace_dir", None) else None,
            "remaining_clicks": getattr(args, "remaining_clicks", None),
            "backplay_plan": str(args.backplay_plan) if getattr(args, "backplay_plan", None) else None,
            "backplay_auto_max_steps": bool(getattr(args, "backplay_auto_max_steps", False)),
            "results": batch_rows,
        }
        summary_path = out_root / "summary.json"
        summary_path.write_text(
            json.dumps(batch_summary, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        if worker_indexed_rollouts:
            groups = [g for _, g in worker_indexed_rollouts]
            rollout_index = {
                "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "checkpoint": str(args.checkpoint),
                "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
                "group_count": len(groups),
                "total_rollouts": sum(int(g["group_size"]) for g in groups),
                "proved_rollouts": sum(int(g["proved_rollouts"]) for g in groups),
                "rollout_group_size": int(args.rollout_group_size),
                "rollout_temperature": float(args.rollout_temperature),
                "rollout_top_k": int(args.rollout_top_k),
                "elapsed_sec": round(batch_elapsed, 2),
                "groups": groups,
            }
            (out_root / "rollouts_index.json").write_text(
                json.dumps(rollout_index, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
        print(
            f"\nBatch complete: Proved {proved_cnt} / {len(batch_rows)} "
            f"({batch_summary['proved_rate'] * 100:.1f}%) in {batch_elapsed:.1f}s -> {summary_path}",
            flush=True,
        )
    return None


def main() -> None:
    """CLI引数を解析して2モード統合（または通常モード単体）のライブ証明テストを実行する。"""
    parser = argparse.ArgumentParser(description="Evaluate PureClickGeometryNet + TheoremDetectorNet live on sakuzu")
    parser.add_argument("--url", default="http://127.0.0.1:5173/plane/", help="作図アプリのURL")
    parser.add_argument(
        "--drawing",
        action="append",
        required=True,
        help="テスト対象の定理JSONファイルまたはディレクトリ（複数指定可。例: --drawing public/drawings --drawing public/exercises）",
    )
    parser.add_argument("--theorem", default=None, help="ディレクトリ指定時に定理名で絞り込む部分一致キーワード（任意）")
    parser.add_argument("--checkpoint", required=True, help="通常モードAIチェックポイント（best.pt）")
    parser.add_argument("--detector-checkpoint", default=None, help="定理適用モードAIチェックポイント（best.pt、Phase 4）")
    parser.add_argument("--detector-threshold", type=float, default=0.35, help="定理検出スコア閾値（既定: 0.35）")
    parser.add_argument("--detector-top-k", type=int, default=10, help="定理検出の最大候補数（既定: 10）")
    parser.add_argument(
        "--auto-theorem-detect",
        action="store_true",
        help="盤面変化直後かつ途中操作なしの通常モード時に自動で定理検出AIを実行し、高スコア候補があれば自動で定理対応付けへ入る",
    )
    parser.add_argument(
        "--auto-detect-threshold",
        type=float,
        default=0.55,
        help="--auto-theorem-detect 時の自動起動スコア閾値（既定: 0.55）",
    )
    parser.add_argument("--output", default="eval_runs/two_mode_latest", help="出力先ディレクトリ")
    parser.add_argument("--drawings-root", default="public/drawings", help="定理ファイル参照ルート")
    parser.add_argument("--max-steps", type=int, default=60, help="最大クリックステップ数")
    parser.add_argument(
        "--search-mode",
        choices=("auto", "greedy", "beam", "mcts", "rollout"),
        default="auto",
        help="探索アルゴリズム（既定: auto = --beam-width>=2 で beam、それ以外は greedy。mcts で PUCT 木探索、rollout で Phase 5C GRPO ロールアウト収集）",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=1,
        help="Phase 5C-3 並列ワーカープロセス数（ヘッドレスバッチ実行時のみ有効、8論理CPU推奨: 4、既定: 1）",
    )
    parser.add_argument(
        "--rollout-group-size",
        type=int,
        default=8,
        help="Phase 5C-3 rollout モード時の1問題あたりロールアウト本数 G（既定: 8）",
    )
    parser.add_argument(
        "--rollout-temperature",
        type=float,
        default=0.8,
        help="Phase 5C-3 rollout モード時の Top-K ピークサンプリング温度（既定: 0.8）",
    )
    parser.add_argument(
        "--rollout-top-k",
        type=int,
        default=6,
        help="Phase 5C-3 rollout モード時にサンプリング候補とする上位 NMS ピーク数 K（既定: 6）",
    )
    parser.add_argument(
        "--rollout-step-penalty",
        type=float,
        default=0.08,
        help="Phase 5C-2 報酬計算における miss/無変化/キャンセル1回あたりペナルティ（既定: 0.08）",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="rollout サンプリング用乱数シード（既定: 42）",
    )
    parser.add_argument(
        "--beam-width",
        type=int,
        default=1,
        help="Phase 5B-1 ビーム探索幅（1=従来の単発グリーディ評価、2以上で Top-K NMS ピーク分岐探索を有効化。推奨: 4）",
    )
    parser.add_argument(
        "--branch-k",
        type=int,
        default=4,
        help="beam / mcts 時に各ノードから展開する上位 NMS ピーク数 K（既定: 4）",
    )
    parser.add_argument(
        "--max-expansions",
        type=int,
        default=120,
        help="beam / mcts 時の1問題あたり最大ノード展開回数上限（既定: 120）",
    )
    parser.add_argument(
        "--value-weight",
        type=float,
        default=2.0,
        help="Phase 5B-2 Value Head 予測値 V(curr, goal) のビーム探索スコア重み（0で Value Head 評価を無効化、既定: 2.0）",
    )
    parser.add_argument(
        "--mcts-c-puct",
        type=float,
        default=1.5,
        help="Phase 5B-2 MCTS（PUCT）の探索係数 c_puct（既定: 1.5）",
    )
    parser.add_argument(
        "--mcts-theorem-top-m",
        type=int,
        default=3,
        help="Step AZ-2: MCTS 探索時に独立分岐させる定理検出候補の上位件数 M（既定: 3、1で従来互換）",
    )
    parser.add_argument(
        "--mcts-policy-temperature",
        type=float,
        default=1.0,
        help="Step AZ-2: mcts_policy_trace の訪問分布 π_MCTS 算出に用いる温度 τ（既定: 1.0）",
    )
    parser.add_argument(
        "--mcts-time-limit-sec",
        type=float,
        default=0.0,
        help="MCTS 1問題あたりの探索時間上限（秒、0 で無制限、既定: 0.0）",
    )
    parser.add_argument(
        "--oracle-theorem-detect",
        action="store_true",
        help="detector未指定時に正解JSON内の定理を定理適用候補として返す（Phase 3互換）",
    )
    parser.add_argument(
        "--backplay-trace-dir",
        default=None,
        help="Step AZ-1: build_backplay_traces.py が出力した Backplay トレースディレクトリ（任意）",
    )
    parser.add_argument(
        "--remaining-clicks",
        type=int,
        default=None,
        help="Step AZ-1: 全対象問題に一律で適用する残りクリック数 n（--backplay-trace-dir と併用）",
    )
    parser.add_argument(
        "--backplay-plan",
        default=None,
        help="Step AZ-1: 問題別の remaining_clicks / max_steps を指定する計画 JSON ファイル（--backplay-trace-dir と併用）",
    )
    parser.add_argument(
        "--backplay-auto-max-steps",
        action="store_true",
        help="Step AZ-1: 残り n クリックに応じて max_steps を min(max_steps, max(n+4, ceil(1.5*n))) へ自動調整する",
    )
    parser.add_argument("--no-save-images", action="store_true", help="各ステップPNGのディスク保存を省略してバッチ評価を高速化する")
    parser.add_argument("--headed", action="store_true", help="ブラウザ上にライブモニターを表示して観察する")
    parser.add_argument("--speed", type=float, default=1.0, help="--headed時の再生速度倍率")
    args = parser.parse_args()
    run_eval(args)


if __name__ == "__main__":
    main()
