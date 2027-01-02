"""public/drawings・public/exercises 配下の作図 JSON へ 2D 相似変換を適用し学習用 JSON を水増しする。

幾何学的性質と反時計回りの角の向きを完全に保つ 2 次元相似変換（回転・一様拡大縮小・平行移動）のみを
適用する（鏡映は角の向きを反転させるため行わない）。変換後の全クリック座標が標準キャンバス範囲内に
収まるようスケール補正と平行移動クランプを自動適用する。

使い方:
    python3 src/py/data/augment_drawings.py

コマンドラインオプション:
    --input <path>           入力 JSON ファイルまたはディレクトリ（複数指定可。既定: public/drawings, public/exercises）
    --output <dir>           拡張済み JSON の出力先ディレクトリ（既定: work/drawings_augmented）
    --variants <N>           1 問題あたりに生成する変換バリエーション数（既定: 5。元データ込みで N+1 倍）
    --max-angle-deg <deg>    回転角の最大絶対値（度、既定: 180.0 = 全方向回転）
    --scale-min <float>      拡大縮小の下限倍率（既定: 0.75）
    --scale-max <float>      拡大縮小の上限倍率（既定: 1.20）
    --max-shift <float>      平行移動の最大幅（作図座標単位、既定: 0.6）
    --seed <int>             乱数シード（既定: 42）
    --no-original            元の未変換 JSON を出力ディレクトリへコピーしない
    --theorem <keyword>      対象問題を絞り込む部分一致キーワード（任意）

出力ファイルフォーマット:
    1. 拡張済み作図 JSON（<output>/<カテゴリ>/<元名>.json および <元名>__aug01.json 等）:
       元の作図 JSON（version 4 形式）と同一スキーマで、全 click 操作座標を相似変換したもの。
    2. マニフェスト JSON（<outputの親>/<output名>_manifest.json）:
       [
         {
           "file": "drawings/01_lines_and_angles/vertical_angles_are_equal__aug01.json",
           "source": "drawings/01_lines_and_angles/vertical_angles_are_equal.json",
           "variant": "aug01",            // 元コピーは "original"
           "params": {                    // 適用した相似変換パラメーター
             "angle_deg": 42.5,
             "scale": 0.93,
             "tx": -0.12,
             "ty": 0.08
           }
         }
       ]

サマリー出力の意味:
    例: [OK] augment_drawings summary: sources=336, written=2016, variants=5 -> work/drawings_augmented (manifest: work/drawings_augmented_manifest.json)
    - [OK] / [FAIL] : 1 件以上書き出せて正常終了すれば [OK]、0 件なら [FAIL]
    - sources       : 入力として読み込んだ元の作図 JSON 件数
    - written       : 出力先へ書き出した総 JSON 件数（元コピー＋水増し分）
    - variants      : 1 問題あたりに生成した相似変換バリエーション数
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


def collect_input_entries(
    input_paths: list[Path],
    theorem_filter: str | None,
) -> list[tuple[Path, Path]]:
    """
    1つ以上の入力パスから (元JSONファイル, 出力用相対パス) の一覧を収集する。
    複数入力時は名前衝突を防ぐため各入力ルート名のサブディレクトリを先頭に付与する。
    """
    use_namespace = len(input_paths) >= 2
    used_namespaces: set[str] = set()
    entries: list[tuple[Path, Path]] = []
    keyword = theorem_filter.replace("\\", "/") if theorem_filter else None

    for idx, input_path in enumerate(input_paths):
        if input_path.is_file():
            input_root = input_path.parent
            raw_files = [input_path]
            base_ns = input_path.parent.name or f"input_{idx}"
        else:
            input_root = input_path
            raw_files = sorted(input_path.rglob("*.json"))
            base_ns = input_path.name or f"input_{idx}"

        ns = base_ns
        if use_namespace:
            while ns in used_namespaces:
                ns = f"{base_ns}_{idx}"
            used_namespaces.add(ns)

        for jf in raw_files:
            rel = jf.relative_to(input_root)
            out_rel = (Path(ns) / rel) if use_namespace else rel
            if keyword:
                if (
                    keyword not in out_rel.as_posix()
                    and keyword not in rel.as_posix()
                    and keyword not in jf.stem
                ):
                    continue
            entries.append((jf, out_rel))

    return entries


def main() -> None:
    """CLI引数を解析し、入力ディレクトリ配下の定理・演習JSONをデータ拡張して保存する。"""
    parser = argparse.ArgumentParser(description="Augment sakuzu drawing JSONs with 2D similarity transforms")
    parser.add_argument(
        "--input",
        action="append",
        default=None,
        help="入力JSONファイルまたはディレクトリ（複数指定可。既定: public/drawings, public/exercises）",
    )
    parser.add_argument(
        "--output",
        default="work/drawings_augmented",
        help="拡張済みJSONの出力ディレクトリ（既定: work/drawings_augmented）",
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

    input_paths = [Path(p) for p in (args.input or ["public/drawings", "public/exercises"])]
    entries = collect_input_entries(input_paths, args.theorem)

    if not entries:
        joined = ", ".join(str(p) for p in input_paths)
        raise SystemExit(f"対象のJSONファイルが見つかりません: {joined}")

    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)

    rng = random.Random(args.seed)
    manifest: list[dict[str, Any]] = []
    total_written = 0

    for src, rel in entries:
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
    status = "OK" if total_written > 0 else "FAIL"
    print(
        f"[{status}] augment_drawings summary: sources={len(entries)}, written={total_written}, "
        f"variants={args.variants} -> {out_dir} (manifest: {manifest_path})"
    )


if __name__ == "__main__":
    main()
