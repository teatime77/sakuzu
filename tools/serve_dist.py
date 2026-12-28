#!/usr/bin/env python3
"""
Colab Pro / ヘッドレス評価用の軽量静的 HTTP サーバー。

Node.js / Vite なしで `vite build` 済みの `dist/` を配信しつつ、
`app/local-files.ts` が参照する `/__local-files/list` と `/__local-files/text` API も提供する。

使い方:
    python tools/serve_dist.py --dist dist --root . --host 127.0.0.1 --port 5173
"""

from __future__ import annotations

import argparse
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import urllib.parse


mimetypes.add_type("application/javascript; charset=utf-8", ".mjs")
mimetypes.add_type("application/javascript; charset=utf-8", ".js")
mimetypes.add_type("application/json; charset=utf-8", ".json")


def make_handler(dist_dir: Path, project_root: Path, quiet: bool) -> type[SimpleHTTPRequestHandler]:
    """dist 配信と /__local-files API を処理するハンドラクラスを生成する。"""
    dist_resolved = dist_dir.resolve()
    root_resolved = project_root.resolve()

    def resolve_inside_root(rel_path: str | None) -> Path:
        if not rel_path or "\x00" in rel_path:
            raise ValueError("pathを指定してください。")
        candidate = (root_resolved / rel_path).resolve()
        try:
            candidate.relative_to(root_resolved)
        except ValueError as exc:
            raise PermissionError("プロジェクト外のパスは使用できません。") from exc
        return candidate

    class SakuzuDistHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(dist_resolved), **kwargs)

        def log_message(self, format: str, *args) -> None:  # noqa: A002
            if not quiet:
                super().log_message(format, *args)

        def _send_text(self, status: int, body: str, content_type: str = "text/plain; charset=utf-8") -> None:
            raw = body.encode("utf-8")
            self.send_response(status)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlsplit(self.path)
            if parsed.path in ("/__local-files/list", "/__local-files/text"):
                qs = urllib.parse.parse_qs(parsed.query)
                rel = qs.get("path", [None])[0]
                try:
                    target = resolve_inside_root(rel)
                    if parsed.path.endswith("/list"):
                        if not target.is_dir():
                            self._send_text(HTTPStatus.NOT_FOUND, "ディレクトリが見つかりません。")
                            return
                        names: list[str] = []
                        for fp in sorted(target.rglob("*")):
                            if fp.is_file() and not any(part.startswith(".") for part in fp.relative_to(target).parts):
                                names.append(fp.relative_to(target).as_posix())
                        self._send_text(
                            HTTPStatus.OK,
                            json.dumps(names, ensure_ascii=False),
                            "application/json; charset=utf-8",
                        )
                        return

                    if not target.is_file():
                        self._send_text(HTTPStatus.NOT_FOUND, "ファイルが見つかりません。")
                        return
                    self._send_text(HTTPStatus.OK, target.read_text(encoding="utf-8"))
                    return
                except ValueError as exc:
                    self._send_text(HTTPStatus.BAD_REQUEST, str(exc))
                    return
                except PermissionError as exc:
                    self._send_text(HTTPStatus.FORBIDDEN, str(exc))
                    return
                except Exception as exc:
                    self._send_text(HTTPStatus.INTERNAL_SERVER_ERROR, str(exc))
                    return

            super().do_GET()

    return SakuzuDistHandler


def main() -> None:
    parser = argparse.ArgumentParser(description="Static HTTP server for sakuzu dist/ on Colab")
    parser.add_argument("--dist", default="dist", help="vite build 出力ディレクトリ（既定: dist）")
    parser.add_argument("--root", default=".", help="/__local-files API のプロジェクトルート（既定: .）")
    parser.add_argument("--host", default="127.0.0.1", help="待受ホスト（既定: 127.0.0.1）")
    parser.add_argument("--port", type=int, default=5173, help="待受ポート（既定: 5173）")
    parser.add_argument("--verbose", action="store_true", help="アクセスログを表示する")
    args = parser.parse_args()

    dist_dir = Path(args.dist).resolve()
    project_root = Path(args.root).resolve()
    if not (dist_dir / "plane/index.html").is_file():
        raise FileNotFoundError(f"Built plane/index.html not found under: {dist_dir}")

    handler_cls = make_handler(dist_dir, project_root, quiet=not args.verbose)
    server = ThreadingHTTPServer((args.host, args.port), handler_cls)
    print(f"[serve_dist] Serving {dist_dir} at http://{args.host}:{args.port}/plane/ (root={project_root})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
