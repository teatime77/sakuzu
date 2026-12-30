#!/usr/bin/env python3
"""sakuzu 作図証明アプリに対する統一環境アダプタ（SakuzuEnv）。

Phase R3-3: Playwright 起動・URL 接続・Base64 PNG 変換・リプレイ・剪定 API を
単一クラス `SakuzuEnv`（＋差し替え可能な `SakuzuBackend`）へ集約する。
Phase R5 での Chromium レス Node 常駐ワーカー化では、Backend 実装を差し替えるだけで
探索・蒸留・強化学習スクリプト全体を高速化できる。
"""

from __future__ import annotations

import base64
from dataclasses import dataclass, field
import io
import json
from pathlib import Path
import struct
import subprocess
from typing import Any, Protocol
import unicodedata
import zlib

import numpy as np
from PIL import Image

from tools.theorem_dag import TheoremDag, normalize_rel_path


# ---------------------------------------------------------------------------
# 共通ユーティリティ（画像・パス・問題収集）
# ---------------------------------------------------------------------------


def norm_nfc(text: str) -> str:
    """Unicode NFC 正規化＋スラッシュ区切りへ統一する。"""
    return unicodedata.normalize("NFC", str(text).replace("\\", "/"))


def decode_data_url_png(data_url: str) -> Image.Image:
    """data:image/png;base64,... 文字列を RGB PIL.Image へデコードする。"""
    prefix = "base64,"
    idx = data_url.find(prefix)
    raw = data_url[idx + len(prefix) :] if idx >= 0 else data_url
    return Image.open(io.BytesIO(base64.b64decode(raw))).convert("RGB")


def encode_png_data_url(img: Image.Image) -> str:
    """PIL.Image を data:image/png;base64,... 文字列へエンコードする。"""
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def save_target_map_f16z(path: Path, target_map: np.ndarray) -> None:
    """128x128 ターゲットマップを zlib 圧縮 float16 (.f16z) として保存する（train_visual_student.py 互換）。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    flat = np.asarray(target_map, dtype=np.float32).reshape(-1).tolist()
    raw = struct.pack(f"<{len(flat)}e", *flat)
    path.write_bytes(zlib.compress(raw, level=6))


def strip_theorem_json(data: dict[str, Any]) -> dict[str, Any]:
    """モデル側へ不要なメタデータを除いた問題 JSON を返す。"""
    out: dict[str, Any] = {
        "version": data.get("version", 4),
        "operations": data.get("operations", []),
    }
    if "theoremStartIndex" in data:
        out["theoremStartIndex"] = data["theoremStartIndex"]
    if "theoremConclusionShapeIds" in data:
        out["theoremConclusionShapeIds"] = data["theoremConclusionShapeIds"]
    if "isAxiom" in data:
        out["isAxiom"] = data["isAxiom"]
    if "axiomConclusions" in data:
        out["axiomConclusions"] = data["axiomConclusions"]
    return out


def _should_skip_drawing_file(path: Path, rel: str, *, exclude_axioms: bool) -> bool:
    """問題 JSON として不適（非作図 JSON・公理ファイル）なら True を返す。"""
    rel_parts = norm_nfc(rel).split("/")
    if exclude_axioms and ("00_公理" in rel_parts or "00_公理" in norm_nfc(path.as_posix()).split("/")):
        return True
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return True
    if not isinstance(data, dict) or not isinstance(data.get("operations"), list):
        return True
    if exclude_axioms and bool(data.get("isAxiom")):
        return True
    return False


def collect_drawing_entries(
    drawing_args: list[str],
    theorem_filter: str | None = None,
    *,
    exclude_axioms: bool = True,
) -> list[tuple[Path, str]]:
    """指定ファイル/ディレクトリ群から証明対象の問題 JSON の (絶対パス, 基準相対パス) 一覧を収集する。

    既定では公理ファイル（`isAxiom: true` または `00_公理/` 配下）および
    `operations` を持たないメタ JSON（`teacher_batch.json` 等）を除外する。
    """
    entries: list[tuple[Path, str]] = []
    seen: set[Path] = set()
    kw = norm_nfc(theorem_filter) if theorem_filter else None

    for raw in drawing_args:
        p = Path(raw).resolve()
        if p.is_file():
            if p not in seen:
                rel = norm_nfc(p.name)
                if (kw is None or kw in rel) and not _should_skip_drawing_file(
                    p, rel, exclude_axioms=exclude_axioms
                ):
                    entries.append((p, rel))
                    seen.add(p)
        elif p.is_dir():
            for jf in sorted(p.rglob("*.json")):
                resolved = jf.resolve()
                if resolved in seen:
                    continue
                rel = norm_nfc(jf.relative_to(p).as_posix())
                if kw is not None and kw not in rel:
                    continue
                if _should_skip_drawing_file(resolved, rel, exclude_axioms=exclude_axioms):
                    continue
                entries.append((resolved, rel))
                seen.add(resolved)
        else:
            raise FileNotFoundError(f"Drawing path not found: {raw}")
    return entries


# ---------------------------------------------------------------------------
# バックエンド抽象化プロトコル & Playwright 実装
# ---------------------------------------------------------------------------


class SakuzuBackend(Protocol):
    """作図環境バックエンドが満たすべき最小プロトコル。"""

    def init_proof_session(self, drawing_json: dict[str, Any]) -> dict[str, Any]: ...
    def capture_workspace(self, options: dict[str, Any] | None = None) -> dict[str, Any]: ...
    def execute_click(self, u: float, v: float) -> dict[str, Any]: ...
    def submit_theorem_candidates(
        self,
        candidates: list[dict[str, Any]],
        disable_on_empty: bool = False,
    ) -> dict[str, Any]: ...
    def replay_actions(self, actions: list[dict[str, Any]]) -> dict[str, Any]: ...
    def prune_current_proof(self) -> dict[str, Any]: ...
    def compute_target_map_for_op(
        self,
        op_json: dict[str, Any],
        options: dict[str, Any] | None = None,
    ) -> dict[str, Any]: ...
    def compute_bbox_for_shape_ids(self, shape_ids: list[str]) -> dict[str, Any] | None: ...
    def capture_theorem_template(self, theorem_json: dict[str, Any], size: int = 256) -> dict[str, Any]: ...
    def execute_operation(self, op_json: dict[str, Any]) -> dict[str, Any]: ...
    def get_state_summary(self) -> dict[str, Any]: ...
    def reset(self) -> None: ...
    def close(self) -> None: ...


class PlaywrightSakuzuBackend:
    """Playwright + window.__sakuzuAutomation を用いた標準バックエンド実装。"""

    def __init__(
        self,
        url: str = "http://127.0.0.1:5173/plane/",
        *,
        headed: bool = False,
        timeout_ms: int = 30000,
    ) -> None:
        from playwright.sync_api import sync_playwright

        self.url = url
        self.headed = headed
        self._pw = sync_playwright().start()
        self._browser = self._pw.chromium.launch(headless=not headed)
        self._context = self._browser.new_context(viewport={"width": 1440, "height": 900})
        self.page = self._context.new_page()
        self.page.set_default_timeout(timeout_ms)
        self.page.goto(url, wait_until="domcontentloaded")
        self.page.wait_for_function("() => Boolean(window.__sakuzuAutomation)", timeout=timeout_ms)

    def init_proof_session(self, drawing_json: dict[str, Any]) -> dict[str, Any]:
        return self.page.evaluate(
            "(d) => window.__sakuzuAutomation.initAiProofSession(d)",
            drawing_json,
        )

    def capture_workspace(self, options: dict[str, Any] | None = None) -> dict[str, Any]:
        if options is None:
            return self.page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
        return self.page.evaluate(
            "(opt) => window.__sakuzuAutomation.captureAiWorkspace(opt)",
            options,
        )

    def execute_click(self, u: float, v: float) -> dict[str, Any]:
        return self.page.evaluate(
            "([u, v]) => window.__sakuzuAutomation.executeAiClick(u, v)",
            [float(u), float(v)],
        )

    def submit_theorem_candidates(
        self,
        candidates: list[dict[str, Any]],
        disable_on_empty: bool = False,
    ) -> dict[str, Any]:
        return self.page.evaluate(
            "([cands, opt]) => window.__sakuzuAutomation.submitTheoremCandidates(cands, opt)",
            [candidates, {"disableOnEmpty": bool(disable_on_empty)}],
        )

    def replay_actions(self, actions: list[dict[str, Any]]) -> dict[str, Any]:
        return self.page.evaluate(
            "(acts) => window.__sakuzuAutomation.replayAiSessionActions(acts)",
            actions,
        )

    def prune_current_proof(self) -> dict[str, Any]:
        return self.page.evaluate("() => window.__sakuzuAutomation.pruneCurrentProof()")

    def compute_target_map_for_op(
        self,
        op_json: dict[str, Any],
        options: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        return self.page.evaluate(
            "([op, opt]) => window.__sakuzuAutomation.computeAiTargetMapForOp(op, opt)",
            [op_json, options or {}],
        )

    def compute_bbox_for_shape_ids(self, shape_ids: list[str]) -> dict[str, Any] | None:
        return self.page.evaluate(
            "(ids) => window.__sakuzuAutomation.computeWorkspaceBboxForShapeIds(ids)",
            shape_ids,
        )

    def capture_theorem_template(self, theorem_json: dict[str, Any], size: int = 256) -> dict[str, Any]:
        return self.page.evaluate(
            "([d, sz]) => window.__sakuzuAutomation.captureTheoremTemplate(d, sz)",
            [theorem_json, int(size)],
        )

    def execute_operation(self, op_json: dict[str, Any]) -> dict[str, Any]:
        return self.page.evaluate(
            "(op) => window.__sakuzuAutomation.executeOperation(op)",
            op_json,
        )

    def get_state_summary(self) -> dict[str, Any]:
        return self.page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")

    def reset(self) -> None:
        self.page.evaluate("() => window.__sakuzuAutomation.reset()")

    def close(self) -> None:
        try:
            self._context.close()
        except Exception:
            pass
        try:
            self._browser.close()
        except Exception:
            pass
        try:
            self._pw.stop()
        except Exception:
            pass


class NodeWorkerSakuzuBackend:
    """Chromium / Vite 不要の Node.js 常駐 JSON-Lines RPC バックエンド（Phase R5-1）。"""

    def __init__(self, *, cwd: str | Path | None = None, node_bin: str = "node") -> None:
        root = Path(cwd) if cwd is not None else Path(__file__).resolve().parent.parent
        worker_script = root / "tools/node_env_worker.mjs"
        self._proc = subprocess.Popen(
            [node_bin, str(worker_script)],
            cwd=str(root),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        self._req_id = 0
        self.canvas_backend = str(self._call("ping").get("canvasBackend", "unknown"))

    def _call(self, method: str, *params: Any) -> Any:
        assert self._proc.stdin is not None and self._proc.stdout is not None
        self._req_id += 1
        req = {"id": self._req_id, "method": method, "params": list(params)}
        self._proc.stdin.write(json.dumps(req, ensure_ascii=False) + "\n")
        self._proc.stdin.flush()
        while True:
            line = self._proc.stdout.readline()
            if not line:
                err_txt = self._proc.stderr.read() if self._proc.stderr else ""
                raise RuntimeError(f"node_env_worker exited unexpectedly: {err_txt[:400]}")
            stripped = line.strip()
            if not stripped.startswith("{"):
                continue
            resp = json.loads(stripped)
            if resp.get("id") != self._req_id:
                continue
            if not resp.get("ok", False):
                raise RuntimeError(f"node_env_worker [{method}] failed: {resp.get('error')}")
            return resp.get("result")

    def init_proof_session(self, drawing_json: dict[str, Any]) -> dict[str, Any]:
        return self._call("initAiProofSession", drawing_json)

    def capture_workspace(self, options: dict[str, Any] | None = None) -> dict[str, Any]:
        return self._call("captureAiWorkspace", options) if options is not None else self._call("captureAiWorkspace")

    def execute_click(self, u: float, v: float) -> dict[str, Any]:
        return self._call("executeAiClick", float(u), float(v))

    def submit_theorem_candidates(
        self,
        candidates: list[dict[str, Any]],
        disable_on_empty: bool = False,
    ) -> dict[str, Any]:
        return self._call("submitTheoremCandidates", candidates, {"disableOnEmpty": bool(disable_on_empty)})

    def replay_actions(self, actions: list[dict[str, Any]]) -> dict[str, Any]:
        return self._call("replayAiSessionActions", actions)

    def prune_current_proof(self) -> dict[str, Any]:
        return self._call("pruneCurrentProof")

    def compute_target_map_for_op(
        self,
        op_json: dict[str, Any],
        options: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        return self._call("computeAiTargetMapForOp", op_json, options or {})

    def compute_bbox_for_shape_ids(self, shape_ids: list[str]) -> dict[str, Any] | None:
        return self._call("computeWorkspaceBboxForShapeIds", shape_ids)

    def capture_theorem_template(self, theorem_json: dict[str, Any], size: int = 256) -> dict[str, Any]:
        return self._call("captureTheoremTemplate", theorem_json, int(size))

    def execute_operation(self, op_json: dict[str, Any]) -> dict[str, Any]:
        return self._call("executeOperation", op_json)

    def get_state_summary(self) -> dict[str, Any]:
        return self._call("getStateSummary")

    def reset(self) -> None:
        self._call("reset")

    def close(self) -> None:
        if self._proc.poll() is None:
            try:
                self._call("shutdown")
            except Exception:
                pass
            try:
                self._proc.terminate()
                self._proc.wait(timeout=3)
            except Exception:
                self._proc.kill()


# ---------------------------------------------------------------------------
# Gymnasium 互換の統一環境ラッパ SakuzuEnv
# ---------------------------------------------------------------------------


@dataclass
class EnvSnapshot:
    """1局面の観測・目標評価・盤面サマリーを束ねるスナップショット。"""

    curr_data_url: str
    goal_data_url: str
    mode: str
    goal_eval: dict[str, Any]
    state_summary: dict[str, Any]
    workspace: dict[str, Any] = field(default_factory=dict)

    @property
    def completed(self) -> bool:
        return bool(self.goal_eval.get("completed", False))

    def curr_image(self) -> Image.Image:
        return decode_data_url_png(self.curr_data_url)

    def goal_image(self) -> Image.Image:
        return decode_data_url_png(self.goal_data_url)


class SakuzuEnv:
    """探索・蒸留・強化学習が共通利用する単一の幾何証明環境アダプタ。"""

    def __init__(
        self,
        backend: SakuzuBackend,
        *,
        drawings_root: str | Path = "public/drawings",
        dag_json_path: str | Path | None = None,
    ) -> None:
        self.backend = backend
        self.drawings_root = Path(drawings_root)
        self.dag = TheoremDag.load(self.drawings_root, dag_json_path)
        self.actions: list[dict[str, Any]] = []
        self.goal_set: dict[str, Any] = {}
        self.theorem_start_index: int = 0
        self.current_problem_rel: str = ""
        self._theorem_json_cache: dict[str, dict[str, Any]] = {}

    @classmethod
    def from_playwright(
        cls,
        url: str = "http://127.0.0.1:5173/plane/",
        *,
        drawings_root: str | Path = "public/drawings",
        dag_json_path: str | Path | None = None,
        headed: bool = False,
    ) -> "SakuzuEnv":
        backend = PlaywrightSakuzuBackend(url=url, headed=headed)
        return cls(backend=backend, drawings_root=drawings_root, dag_json_path=dag_json_path)

    @classmethod
    def from_node_worker(
        cls,
        *,
        drawings_root: str | Path = "public/drawings",
        dag_json_path: str | Path | None = None,
        cwd: str | Path | None = None,
    ) -> "SakuzuEnv":
        backend = NodeWorkerSakuzuBackend(cwd=cwd)
        return cls(backend=backend, drawings_root=drawings_root, dag_json_path=dag_json_path)

    @classmethod
    def create(
        cls,
        *,
        backend: str = "playwright",
        url: str = "http://127.0.0.1:5173/plane/",
        drawings_root: str | Path = "public/drawings",
        dag_json_path: str | Path | None = None,
        headed: bool = False,
    ) -> "SakuzuEnv":
        if backend == "node" and not headed:
            return cls.from_node_worker(drawings_root=drawings_root, dag_json_path=dag_json_path)
        return cls.from_playwright(
            url=url,
            drawings_root=drawings_root,
            dag_json_path=dag_json_path,
            headed=headed,
        )

    def __enter__(self) -> "SakuzuEnv":
        return self

    def __exit__(self, *_exc: object) -> None:
        self.close()

    def close(self) -> None:
        self.backend.close()

    def load_theorem_json(self, theorem_rel: str) -> dict[str, Any]:
        """公理・定理 JSON をキャッシュ付きで読み込む。"""
        norm = normalize_rel_path(theorem_rel)
        cached = self._theorem_json_cache.get(norm)
        if cached is not None:
            return cached
        full_path = self.drawings_root / norm
        data = strip_theorem_json(json.loads(full_path.read_text(encoding="utf-8")))
        self._theorem_json_cache[norm] = data
        return data

    def is_allowed_theorem(self, candidate_rel: str) -> bool:
        """現在の問題に対して候補定理が循環証明を生まず適用許可されるか判定する。"""
        return self.dag.is_allowed_candidate(self.current_problem_rel, candidate_rel)

    def reset(
        self,
        drawing_json: dict[str, Any],
        *,
        problem_rel: str = "",
        prefix_actions: list[dict[str, Any]] | None = None,
    ) -> EnvSnapshot:
        """問題 JSON でセッションを初期化し、必要なら prefix 行動列をリプレイする。"""
        self.current_problem_rel = normalize_rel_path(problem_rel)
        init_res = self.backend.init_proof_session(drawing_json)
        self.goal_set = init_res.get("goalSet", {})
        self.theorem_start_index = int(init_res.get("theoremStartIndex", 0))
        self.actions = []

        if prefix_actions:
            return self.restore_state(prefix_actions)

        cap = self.backend.capture_workspace()
        state = self.backend.get_state_summary()
        return EnvSnapshot(
            curr_data_url=str(cap.get("currDataUrl", "")),
            goal_data_url=str(cap.get("goalDataUrl", "")),
            mode=str(cap.get("mode", "normal")),
            goal_eval=cap.get("goalEvaluation") or init_res.get("goalEvaluation") or {},
            state_summary=state,
            workspace=cap,
        )

    def clone_state(self) -> list[dict[str, Any]]:
        """現在局面を軽量な行動履歴コピーとして保存する。"""
        return [dict(a) for a in self.actions]

    def restore_state(self, actions: list[dict[str, Any]]) -> EnvSnapshot:
        """保存済み行動履歴を高速リプレイして局面を復元する。"""
        self.actions = [dict(a) for a in actions]
        res = self.backend.replay_actions(self.actions)
        ws = res.get("capture") or res.get("workspace") or {}
        if not ws.get("currDataUrl"):
            ws = self.backend.capture_workspace()
        return EnvSnapshot(
            curr_data_url=str(ws.get("currDataUrl", "")),
            goal_data_url=str(ws.get("goalDataUrl", "")),
            mode=str(ws.get("mode", "normal")),
            goal_eval=res.get("goalEvaluation") or ws.get("goalEvaluation") or {},
            state_summary=res.get("stateSummary") or self.backend.get_state_summary(),
            workspace=ws,
        )

    def step_click(self, u: float, v: float) -> tuple[EnvSnapshot, dict[str, Any]]:
        """正規化座標 (u, v) を1クリック実行し、更新後スナップショットと生結果を返す。"""
        action = {"kind": "click", "u": float(u), "v": float(v)}
        res = self.backend.execute_click(u, v)
        self.actions.append(action)
        cap = self.backend.capture_workspace()
        snap = EnvSnapshot(
            curr_data_url=str(cap.get("currDataUrl", "")),
            goal_data_url=str(cap.get("goalDataUrl", "")),
            mode=str(cap.get("mode", "normal")),
            goal_eval=res.get("goalEvaluation") or cap.get("goalEvaluation") or {},
            state_summary=res.get("stateSummary") or self.backend.get_state_summary(),
            workspace=cap,
        )
        return snap, res

    def step_theorem_candidates(
        self,
        candidates: list[dict[str, Any]],
        *,
        disable_on_empty: bool = False,
    ) -> tuple[EnvSnapshot, dict[str, Any]]:
        """定理候補リストを投入し、更新後スナップショットと採択結果を返す。"""
        res = self.backend.submit_theorem_candidates(candidates, disable_on_empty=disable_on_empty)
        self.actions.append(
            {
                "kind": "submit_candidates",
                "candidates": candidates,
                "options": {"disableOnEmpty": bool(disable_on_empty)},
            }
        )
        cap = self.backend.capture_workspace()
        snap = EnvSnapshot(
            curr_data_url=str(cap.get("currDataUrl", "")),
            goal_data_url=str(cap.get("goalDataUrl", "")),
            mode=str(cap.get("mode", "normal")),
            goal_eval=res.get("goalEvaluation") or cap.get("goalEvaluation") or {},
            state_summary=self.backend.get_state_summary(),
            workspace=cap,
        )
        return snap, res

    def capture(
        self,
        *,
        hint_targets: list[dict[str, Any]] | None = None,
        target_map_options: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """現在のワークスペース画像・レイアウト・任意ターゲットマップを取得する。"""
        opt: dict[str, Any] = {}
        if hint_targets is not None:
            opt["hintTargets"] = hint_targets
        if target_map_options is not None:
            opt["targetMapOptions"] = target_map_options
        return self.backend.capture_workspace(opt if opt else None)

    def prune_proof(self) -> dict[str, Any]:
        """依存グラフ逆探索で現在の証明から不要操作を剪定した結果を返す。"""
        return self.backend.prune_current_proof()
