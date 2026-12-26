"""
public/drawings 以下の作図・定理JSON（version 3）に対して、
幾何学的性質と反時計回りの角の向きを完全に保つ2次元相似変換
（回転・一様拡大縮小・平行移動）を適用し、学習用JSONを水増しするスクリプト。

注意:
    鏡映（左右/上下反転）は反時計回りの角度定義を反転させてしまうため行わない。
    変換後の全クリック座標が sakuzu の標準キャンバス表示範囲内に収まるよう
    自動でスケール補正と平行移動クランプを行う。

使い方:
    1. 39定理から各5パターン（計234ファイル ≒ 約7,000〜8,000ステップ）を生成:
         python tools/augment_drawings.py --input public/drawings --output drawings_augmented --variants 5
    2. Playwright で AI向け画像を生成:
         python tools/generate_dataset.py --input drawings_augmented --output dataset_ai_aug --ai-view
    3. 純粋視覚生徒AI（VisualGeometryNet）で学習:
         python tools/train_visual_student.py --dataset-dir dataset_ai_aug --output-dir checkpoints/visual_student
"""

from __future__ import annotations

import argparse
import copy
import json
import math
from pathlib import Path
import random
from typing import Any


SAFE_MIN_X = -6.3
SAFE_MAX_X = 1.6
SAFE_MIN_Y = -2.0
SAFE_MAX_Y = 2.0


def extract_click_coords(operations: list[dict[str, Any]]) -> list[tuple[float, float]]:
    """操作列からすべての click 座標 (x, y) を抽出する。"""
    coords: list[tuple[float, float]] = []
    for op in operations:
        if op.get("op") == "click" and "x" in op and "y" in op:
            coords.append((float(op["x"]), float(op["y"])))
    return coords


def transform_point(
    x: float,
    y: float,
    cx: float,
    cy: float,
    cos_t: float,
    sin_t: float,
    scale: float,
    tx: float,
    ty: float,
) -> tuple[float, float]:
    """中心 (cx, cy) 周りに回転・拡大縮小し、さらに (tx, ty) 平行移動する。"""
    dx = (x - cx) * scale
    dy = (y - cy) * scale
    rx = dx * cos_t - dy * sin_t + cx + tx
    ry = dx * sin_t + dy * cos_t + cy + ty
    return rx, ry


def augment_drawing_data(
    drawing_data: dict[str, Any],
    rng: random.Random,
    max_angle_deg: float,
    scale_min: float,
    scale_max: float,
    max_shift: float,
) -> tuple[dict[str, Any], dict[str, float]]:
    """単一の作図JSONに対して安全範囲内の相似変換（回転・拡大縮小・平行移動）を適用する。"""
    out = copy.deepcopy(drawing_data)
    ops: list[dict[str, Any]] = out.get("operations", [])
    coords = extract_click_coords(ops)
    if not coords:
        return out, {"angle_deg": 0.0, "scale": 1.0, "tx": 0.0, "ty": 0.0}

    xs = [p[0] for p in coords]
    ys = [p[1] for p in coords]
    cx = (min(xs) + max(xs)) * 0.5
    cy = (min(ys) + max(ys)) * 0.5

    angle_deg = rng.uniform(-max_angle_deg, max_angle_deg)
    angle_rad = math.radians(angle_deg)
    cos_t = math.cos(angle_rad)
    sin_t = math.sin(angle_rad)
    scale = rng.uniform(scale_min, scale_max)

    # 回転・拡大後のバウンディングボックスを確認し、安全範囲に収まるよう必要なら縮小する。
    rot_pts = [transform_point(x, y, cx, cy, cos_t, sin_t, scale, 0.0, 0.0) for x, y in coords]
    r_min_x = min(p[0] for p in rot_pts)
    r_max_x = max(p[0] for p in rot_pts)
    r_min_y = min(p[1] for p in rot_pts)
    r_max_y = max(p[1] for p in rot_pts)

    safe_w = SAFE_MAX_X - SAFE_MIN_X
    safe_h = SAFE_MAX_Y - SAFE_MIN_Y
    cur_w = max(r_max_x - r_min_x, 1e-6)
    cur_h = max(r_max_y - r_min_y, 1e-6)

    fit_ratio = min(1.0, (safe_w * 0.92) / cur_w, (safe_h * 0.92) / cur_h)
    if fit_ratio < 1.0:
        scale *= fit_ratio
        rot_pts = [transform_point(x, y, cx, cy, cos_t, sin_t, scale, 0.0, 0.0) for x, y in coords]
        r_min_x = min(p[0] for p in rot_pts)
        r_max_x = max(p[0] for p in rot_pts)
        r_min_y = min(p[1] for p in rot_pts)
        r_max_y = max(p[1] for p in rot_pts)

    # 全点が安全範囲内に収まる平行移動の許容区間を計算する。
    tx_low = SAFE_MIN_X - r_min_x
    tx_high = SAFE_MAX_X - r_max_x
    ty_low = SAFE_MIN_Y - r_min_y
    ty_high = SAFE_MAX_Y - r_max_y

    if tx_low <= tx_high:
        lo = max(tx_low, -max_shift)
        hi = min(tx_high, max_shift)
        tx = rng.uniform(lo, hi) if lo <= hi else (tx_low + tx_high) * 0.5
    else:
        tx = (tx_low + tx_high) * 0.5

    if ty_low <= ty_high:
        lo = max(ty_low, -max_shift)
        hi = min(ty_high, max_shift)
        ty = rng.uniform(lo, hi) if lo <= hi else (ty_low + ty_high) * 0.5
    else:
        ty = (ty_low + ty_high) * 0.5

    for op in ops:
        if op.get("op") == "click" and "x" in op and "y" in op:
            nx, ny = transform_point(
                float(op["x"]),
                float(op["y"]),
                cx,
                cy,
                cos_t,
                sin_t,
                scale,
                tx,
                ty,
            )
            op["x"] = round(nx, 4)
            op["y"] = round(ny, 4)

    params = {
        "angle_deg": round(angle_deg, 2),
        "scale": round(scale, 4),
        "tx": round(tx, 4),
        "ty": round(ty, 4),
    }
    # AIワークスペース学習データ生成で実データOBBと定理プレビュー向きを合わせるために回転角を保持する。
    out["augmentAngleDeg"] = params["angle_deg"]
    return out, params


def main() -> None:
    """CLI引数を解析し、入力ディレクトリ配下の定理JSONをデータ拡張して保存する。"""
    parser = argparse.ArgumentParser(description="Augment sakuzu drawing JSONs with 2D similarity transforms")
    parser.add_argument(
        "--input",
        default="public/drawings",
        help="入力JSONファイルまたはディレクトリ（既定: public/drawings）",
    )
    parser.add_argument(
        "--output",
        default="drawings_augmented",
        help="拡張済みJSONの出力ディレクトリ（既定: drawings_augmented）",
    )
    parser.add_argument(
        "--variants",
        type=int,
        default=5,
        help="1定理あたりに生成する拡張バリエーション数（既定: 5）",
    )
    parser.add_argument(
        "--max-angle-deg",
        type=float,
        default=180.0,
        help="回転角の最大絶対値（度、既定: 180.0 = 全方向回転）",
    )
    parser.add_argument(
        "--scale-min",
        type=float,
        default=0.75,
        help="拡大縮小の下限倍率（既定: 0.75）",
    )
    parser.add_argument(
        "--scale-max",
        type=float,
        default=1.20,
        help="拡大縮小の上限倍率（既定: 1.20）",
    )
    parser.add_argument(
        "--max-shift",
        type=float,
        default=0.6,
        help="平行移動の最大幅（作図座標単位、既定: 0.6）",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="乱数シード（既定: 42）",
    )
    parser.add_argument(
        "--no-original",
        action="store_true",
        help="元の未変換JSONを出力ディレクトリへコピーしない",
    )
    parser.add_argument(
        "--theorem",
        default=None,
        help="対象定理を絞り込む部分一致キーワード（任意）",
    )
    args = parser.parse_args()

    input_path = Path(args.input)
    if input_path.is_file():
        input_root = input_path.parent
        json_files = [input_path]
    else:
        input_root = input_path
        json_files = sorted(input_path.rglob("*.json"))

    if args.theorem:
        keyword = args.theorem.replace("\\", "/")
        json_files = [
            f for f in json_files
            if keyword in f.relative_to(input_root).as_posix() or keyword in f.stem
        ]

    if not json_files:
        raise SystemExit(f"対象のJSONファイルが見つかりません: {input_path}")

    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)

    rng = random.Random(args.seed)
    manifest: list[dict[str, Any]] = []
    total_written = 0

    for src in json_files:
        rel = src.relative_to(input_root)
        target_parent = out_dir / rel.parent
        target_parent.mkdir(parents=True, exist_ok=True)

        raw_data = json.loads(src.read_text(encoding="utf-8"))

        if not args.no_original:
            orig_dst = target_parent / src.name
            orig_dst.write_text(
                json.dumps(raw_data, ensure_ascii=False, indent=4),
                encoding="utf-8",
            )
            manifest.append({
                "file": orig_dst.relative_to(out_dir).as_posix(),
                "source": rel.as_posix(),
                "variant": "original",
                "params": {"angle_deg": 0.0, "scale": 1.0, "tx": 0.0, "ty": 0.0},
            })
            total_written += 1

        for v in range(1, args.variants + 1):
            aug_data, params = augment_drawing_data(
                drawing_data=raw_data,
                rng=rng,
                max_angle_deg=args.max_angle_deg,
                scale_min=args.scale_min,
                scale_max=args.scale_max,
                max_shift=args.max_shift,
            )
            aug_name = f"{src.stem}__aug{v:02d}.json"
            aug_dst = target_parent / aug_name
            aug_dst.write_text(
                json.dumps(aug_data, ensure_ascii=False, indent=4),
                encoding="utf-8",
            )
            manifest.append({
                "file": aug_dst.relative_to(out_dir).as_posix(),
                "source": rel.as_posix(),
                "variant": f"aug{v:02d}",
                "params": params,
            })
            total_written += 1

    manifest_path = out_dir.parent / f"{out_dir.name}_manifest.json"
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(
        f"Augmented {len(json_files)} theorems -> {total_written} JSON files in {out_dir} "
        f"(manifest: {manifest_path})"
    )


if __name__ == "__main__":
    main()
