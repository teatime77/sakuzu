"""Playwrightの非同期Pageを使ってsakuzuを操作する。ブラウザーの所有権は呼出元にある。"""

from __future__ import annotations

import asyncio
import math
from collections import deque
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from playwright.async_api import Dialog, Page


class AutoRunAPI:
    """各メソッドをawaitする。theorem_folderで保存と一覧の参照先を指定できる。操作は直列化する。"""

    def __init__(self, page: Page, url: str | None = None, timeout_ms: float = 30000,
                 *, theorem_folder: str | None = None):
        if not math.isfinite(timeout_ms) or timeout_ms <= 0:
            raise ValueError("timeout_msには正の有限数を指定してください。")
        self.page = page
        self.url = url
        self.timeout_ms = timeout_ms
        self.theorem_folder = theorem_folder
        self._lock = asyncio.Lock()
        self._errors: list[str] = []
        self._responses: deque[str | None] = deque()
        self._disposed = False
        self._error_handler = lambda error: self._errors.append(str(error))
        self.page.on("pageerror", self._error_handler)
        self.page.on("dialog", self._on_dialog)

    async def _on_dialog(self, dialog: Dialog) -> None:
        """prompt/confirmは事前登録した応答を使う。未登録のダイアログは失敗として解除する。"""
        if dialog.type in ("prompt", "confirm") and self._responses:
            response = self._responses.popleft()
            if response is None:
                await dialog.dismiss()
            else:
                await dialog.accept(response if dialog.type == "prompt" else "")
        else:
            self._errors.append(f"{dialog.type}: {dialog.message}")
            await dialog.dismiss()

    def _check_open(self) -> None:
        if self._disposed or self.page.is_closed():
            raise RuntimeError("AutoRunAPIまたはページは終了しています。")

    async def _raise_errors(self) -> None:
        errors, self._errors = self._errors, []
        browser_errors = await self.page.evaluate("""() => {
            const api = window.sakuzuAutoRun;
            if (!api) return [];
            const errors = api.getState().errors;
            api.clearErrors();
            return errors;
        }""")
        errors.extend(browser_errors)
        if errors:
            raise RuntimeError("\n".join(dict.fromkeys(errors)))

    async def _state(self) -> dict[str, Any]:
        self._check_open()
        return await self.page.evaluate("""() => {
            if (!window.sakuzuAutoRun) {
                throw new Error('先にAutoRunAPI.reset()を実行してください。');
            }
            return window.sakuzuAutoRun.getState();
        }""")

    async def _settle(self) -> None:
        """非同期処理終了または入力待ちを待ち、描画後にも状態を再確認する。"""
        self._check_open()
        await self._raise_errors()
        await self._state()
        try:
            handle = await self.page.wait_for_function("""async () => {
                const api = window.sakuzuAutoRun;
                if (!api || !api.getState().idle) return false;
                await new Promise(resolve => requestAnimationFrame(
                    () => requestAnimationFrame(resolve)));
                return api.getState().idle;
            }""", timeout=self.timeout_ms)
            await handle.dispose()
        except Exception:
            await self._raise_errors()
            raise
        await self._raise_errors()

    async def reset(self) -> None:
        """ページを開き直し、図形・目標・入力途中状態・操作履歴をすべて初期化する。"""
        async with self._lock:
            self._check_open()
            if await self.page.evaluate("() => window.sakuzuAutoRun?.getState().saving ?? false"):
                raise RuntimeError("定理の書込みが終了してから初期化してください。")
            parts = urlsplit(self.url or self.page.url)
            if parts.scheme not in ("http", "https") or not parts.netloc:
                raise ValueError("urlにViteサーバーの作図ページURLを指定してください。")
            query = dict(parse_qsl(parts.query, keep_blank_values=True))
            query.update(mode="edit", autorun="1")
            if self.theorem_folder is not None:
                query["autorun_theorems"] = self.theorem_folder
            url = urlunsplit(parts._replace(query=urlencode(query)))
            self._errors.clear()
            self._responses.clear()
            await self.page.goto(url, wait_until="domcontentloaded", timeout=self.timeout_ms)
            try:
                handle = await self.page.wait_for_function(
                    "() => document.documentElement.dataset.sakuzuReady === 'true' && !!window.sakuzuAutoRun",
                    timeout=self.timeout_ms,
                )
                await handle.dispose()
            except Exception:
                await self._raise_errors()
                raise
            await self._settle()
            await self.page.get_by_role(
                "button", name="教材グラフを閉じて作図画面を表示する", exact=True
            ).click(timeout=self.timeout_ms)
            await self._settle()

    async def getTools(self) -> list[dict[str, str]]:
        """実在するツール名・表示名・DOM識別子を返す。番号の独自割当てはしない。"""
        async with self._lock:
            await self._settle()
            return await self.page.evaluate("() => window.sakuzuAutoRun.getTools()")

    async def selectTool(self, toolId: str) -> None:
        """PointBuilderなどのツール名を指定し、通常のツールボタンをクリックする。"""
        async with self._lock:
            await self._settle()
            if not (await self._state())["canSelectTool"]:
                raise RuntimeError("入力中のダイアログを完了または取り消してからツールを選択してください。")
            tools = await self.page.evaluate("() => window.sakuzuAutoRun.getTools()")
            tool = next((item for item in tools if item["id"] == toolId), None)
            if tool is None:
                raise ValueError(f"不明なツール: {toolId}")
            await self.page.locator(f'button[id="{tool["elementId"]}"]').click(timeout=self.timeout_ms)
            await self._settle()

    async def click(self, x: float, y: float) -> None:
        """ビューポート左上を原点とするCSSピクセル座標を、実際のマウス入力でクリックする。"""
        async with self._lock:
            await self._settle()
            size = await self.page.evaluate("() => ({width: innerWidth, height: innerHeight})")
            if not all(math.isfinite(value) for value in (x, y)) or not (
                0 <= x < size["width"] and 0 <= y < size["height"]
            ):
                raise ValueError("クリック位置はビューポート内の有限の座標で指定してください。")
            await self.page.mouse.click(x, y)
            await self._settle()

    async def pressKey(self, key: str) -> None:
        """Enter、Escape、Control+Aなど、Playwrightのキー表記で押下と解放を行う。"""
        async with self._lock:
            await self._settle()
            await self.page.keyboard.press(key)
            await self._settle()

    async def inputText(self, text: str) -> None:
        """フォーカス中の編集欄を文字列で置換し、input/changeによる属性更新も行う。"""
        async with self._lock:
            await self._settle()
            focused = self.page.locator(":focus")
            if await focused.count() != 1 or not await focused.is_editable():
                raise RuntimeError("編集できる入力欄にフォーカスしてください。")
            await focused.fill(text, timeout=self.timeout_ms)
            await focused.dispatch_event("change", timeout=self.timeout_ms)
            await self._settle()

    async def getImage(self) -> bytes:
        """ビューポートのPNGを返す。画像1ピクセルをclickの1 CSSピクセルに対応させる。"""
        async with self._lock:
            await self._settle()
            return await self.page.screenshot(type="png", full_page=False, scale="css", timeout=self.timeout_ms)

    async def saveTheorem(self, name: str) -> str:
        """証明済みの保存候補を新規保存する。同名、未証明、不完全な履歴、書込失敗は例外。"""
        async with self._lock:
            await self._settle()
            path = await asyncio.wait_for(
                self.page.evaluate("name => window.sakuzuAutoRun.saveTheorem(name)", name),
                timeout=self.timeout_ms / 1000,
            )
            await self._settle()
            return path

    async def getState(self) -> dict[str, Any]:
        """完了・入力待ち・選択ツール・定理開始・保存画面の状態を返す。"""
        async with self._lock:
            await self._settle()
            return await self._state()

    async def waitForIdle(self) -> None:
        """処理と描画が完了するか、理由などの次の入力を待つ状態になるまで待つ。"""
        async with self._lock:
            await self._settle()

    async def queueDialogResponse(self, text: str | None) -> None:
        """次のネイティブprompt/confirmへの応答を先に登録する。Noneは取消。"""
        async with self._lock:
            self._check_open()
            if text is not None and not isinstance(text, str):
                raise TypeError("応答は文字列またはNoneで指定してください。")
            self._responses.append(text)

    async def dispose(self) -> None:
        """自分が登録したイベントを解除する。ページやChromiumは閉じない。"""
        async with self._lock:
            self.page.remove_listener("pageerror", self._error_handler)
            self.page.remove_listener("dialog", self._on_dialog)
            self._disposed = True
