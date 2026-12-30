#!/usr/bin/env python3
"""定理依存 DAG の構築・読み込み・循環証明防止フィルタを提供するモジュール。

Phase R3-1: ディレクトリ名先頭の章番号比較（extract_chapter_index /
is_allowed_theorem_candidate）を廃止し、全公理・定理 JSON の TheoremApply
参照辺から自動構築した DAG（または tmp/theorem_dag.json）に基づいて、
循環辺を生む候補だけを厳密に除外する。
"""

from __future__ import annotations

from collections import deque
import json
from pathlib import Path
import unicodedata
from typing import Iterable


def normalize_rel_path(rel_path: str) -> str:
    """パス区切りを '/' に統一し、Unicode NFC 正規化した相対パスを返す。"""
    s = unicodedata.normalize("NFC", str(rel_path).replace("\\", "/")).strip()
    while s.startswith("./"):
        s = s[2:]
    return s


class TheoremDag:
    """定理・公理間の依存有向非巡回グラフ（DAG）を保持し、適用可否を判定する。

    辺の向き: `u -> v` は「定理 u の証明中で公理・定理 v を適用している（u が v に依存する）」
    ことを表す。したがって定理 target の証明中で候補 candidate を適用すると、
    新たな依存辺 `target -> candidate` が発生する。
    この辺が閉路を作る必要十分条件は：
      1. `candidate == target`（自己ループ）、または
      2. 既存グラフ上で `candidate` から `target` へ有向経路が存在すること（`target` が
         `candidate` の推移的依存先であること）。
    """

    def __init__(
        self,
        deps: dict[str, set[str]],
        axioms: set[str] | None = None,
        theorems: set[str] | None = None,
    ) -> None:
        """依存辺辞書と公理・定理集合からDAGと到達可能性表を構築する。"""
        self.deps: dict[str, set[str]] = {
            normalize_rel_path(k): {normalize_rel_path(v) for v in vs}
            for k, vs in deps.items()
        }
        self.axioms: set[str] = {normalize_rel_path(a) for a in (axioms or set())}
        self.theorems: set[str] = {normalize_rel_path(t) for t in (theorems or set())}
        self.all_nodes: set[str] = set(self.deps.keys()) | self.axioms | self.theorems
        for vs in self.deps.values():
            self.all_nodes.update(vs)
        self._transitive_deps: dict[str, set[str]] = {}
        self._build_reachability()

    def _build_reachability(self) -> None:
        """各ノードから到達可能な推移的依存先集合を事前計算する。"""
        for node in self.all_nodes:
            visited: set[str] = set()
            queue: deque[str] = deque(self.deps.get(node, ()))
            while queue:
                cur = queue.popleft()
                if cur in visited:
                    continue
                visited.add(cur)
                for nxt in self.deps.get(cur, ()):
                    if nxt not in visited:
                        queue.append(nxt)
            self._transitive_deps[node] = visited

    @classmethod
    def from_dag_json(cls, dag_json_path: str | Path) -> "TheoremDag":
        """verify_theorem_dag.mjs が出力した theorem_dag.json から DAG を構築する。"""
        data = json.loads(Path(dag_json_path).read_text(encoding="utf-8"))
        axioms = set(data.get("axioms", []))
        raw_deps = data.get("dependencies", {})
        deps: dict[str, set[str]] = {}
        if isinstance(raw_deps, dict):
            for k, vs in raw_deps.items():
                if isinstance(vs, list):
                    deps[str(k)] = {str(v) for v in vs}
        for edge in data.get("edges", []):
            if isinstance(edge, dict) and "from" in edge and "to" in edge:
                deps.setdefault(str(edge["from"]), set()).add(str(edge["to"]))
            elif isinstance(edge, (list, tuple)) and len(edge) == 2:
                deps.setdefault(str(edge[0]), set()).add(str(edge[1]))
        theorems = set(data.get("theorems", []))
        if not theorems:
            topo = set(data.get("topologicalOrder", []))
            theorems = (topo | set(deps.keys())) - axioms
        return cls(deps=deps, axioms=axioms, theorems=theorems)

    @classmethod
    def from_drawings_root(cls, drawings_root: str | Path) -> "TheoremDag":
        """public/drawings/ 配下の全 JSON の TheoremApply 辺からオンザフライで DAG を構築する。"""
        root = Path(drawings_root)
        deps: dict[str, set[str]] = {}
        axioms: set[str] = set()
        theorems: set[str] = set()
        if not root.exists():
            return cls(deps=deps, axioms=axioms, theorems=theorems)

        for json_path in sorted(root.rglob("*.json")):
            rel = normalize_rel_path(json_path.relative_to(root).as_posix())
            try:
                data = json.loads(json_path.read_text(encoding="utf-8"))
            except Exception:
                continue
            if not isinstance(data, dict):
                continue
            is_axiom = bool(data.get("isAxiom")) or isinstance(data.get("axiomConclusions"), list)
            if is_axiom:
                axioms.add(rel)
            else:
                theorems.add(rel)
            used: set[str] = set()
            for op in data.get("operations", []):
                if isinstance(op, dict) and op.get("op") == "theorem":
                    tf = op.get("theoremFile")
                    if isinstance(tf, str) and tf.strip():
                        used.add(normalize_rel_path(tf))
            deps[rel] = used
        return cls(deps=deps, axioms=axioms, theorems=theorems)

    @classmethod
    def load(
        cls,
        drawings_root: str | Path = "public/drawings",
        dag_json_path: str | Path | None = None,
    ) -> "TheoremDag":
        """dag_json_path が存在すればそれを読み込み、無ければ drawings_root から構築する。"""
        if dag_json_path is not None and Path(dag_json_path).is_file():
            return cls.from_dag_json(dag_json_path)
        return cls.from_drawings_root(drawings_root)

    def has_cycle(self) -> bool:
        """DAG に閉路が存在すれば True を返す。"""
        return any(node in self._transitive_deps.get(node, set()) for node in self.all_nodes)

    def is_allowed_candidate(self, target_rel: str, candidate_rel: str) -> bool:
        """問題 target_rel の証明中に候補 candidate_rel を適用してよいか判定する。

        - candidate_rel == target_rel（自己適用）は常に不許可。
        - target_rel が既知の定理ノードで、candidate_rel が推移的に target_rel に
          依存している場合（適用すると循環証明になる場合）は不許可。
        - 演習問題や自己生成問題（all_nodes に含まれない target_rel）では、
          自己適用でない限り全公理・定理を許可する。
        """
        target = normalize_rel_path(target_rel)
        cand = normalize_rel_path(candidate_rel)
        if not cand or cand == target:
            return False
        if target not in self.all_nodes:
            return True
        if target in self._transitive_deps.get(cand, set()):
            return False
        return True

    def filter_candidates(self, target_rel: str, candidates: Iterable[str]) -> list[str]:
        """候補定理リストから循環を生まない候補のみを元の順序で返す。"""
        return [c for c in candidates if self.is_allowed_candidate(target_rel, c)]
