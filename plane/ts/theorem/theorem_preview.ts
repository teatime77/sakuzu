/** 専用Envによる定理の表示と、図形・ラベルをまとめた画面変換。 */
import { Vec2 } from "@i18n";
import { $grid } from "@layout";
import type { Grid } from "@layout";
import { initPlane } from "../bootstrap";
import { Env } from "../env";
import { Plane } from "../plane_ui";
import { loadShapesJSON } from "../shape_storage";
import type { TheoremDocumentJSON } from "./theorem_document";
import type { TheoremBrowserController } from "./theorem_browser";

/** 画面中央を原点とする直交変換。反転ボタンは現在の表示の上下・左右を反転する。 */
export class TheoremPreviewTransform {
    private a = 1; private b = 0; private c = 0; private d = 1;
    reset(): void { this.a = this.d = 1; this.b = this.c = 0; }
    flipHorizontal(): void { this.a *= -1; this.c *= -1; }
    flipVertical(): void { this.b *= -1; this.d *= -1; }
    rotate(angle: number): void {
        const cosine = Math.cos(angle), sine = Math.sin(angle);
        const { a, b, c, d } = this;
        this.a = cosine * a - sine * b; this.b = sine * a + cosine * b;
        this.c = cosine * c - sine * d; this.d = sine * c + cosine * d;
    }
    /** 回転後も画面の四隅が表示枠に収まる倍率。モデル座標は変更しない。 */
    private scale(width: number, height: number): number {
        return Math.min(1, width / (Math.abs(this.a) * width + Math.abs(this.c) * height), height / (Math.abs(this.b) * width + Math.abs(this.d) * height));
    }
    toScreen(point: Vec2, width: number, height: number): Vec2 {
        const x = point.x - width / 2, y = point.y - height / 2, scale = this.scale(width, height);
        return new Vec2(width / 2 + scale * (this.a * x + this.c * y), height / 2 + scale * (this.b * x + this.d * y));
    }
    fromScreen(point: Vec2, width: number, height: number): Vec2 {
        const scale = this.scale(width, height), x = (point.x - width / 2) / scale, y = (point.y - height / 2) / scale;
        const determinant = this.a * this.d - this.b * this.c;
        return new Vec2(width / 2 + (this.d * x - this.c * y) / determinant, height / 2 + (-this.b * x + this.a * y) / determinant);
    }
    css(width: number, height: number): string {
        const scale = this.scale(width, height);
        return `matrix(${scale * this.a},${scale * this.b},${scale * this.c},${scale * this.d},0,0)`;
    }
}

/** プレビューはモーダルで覆わず、作図の右側、幅が足りなければ下側に配置する。 */
export class TheoremPreviewPane {
    readonly env = new Env();
    readonly plane: Plane;
    readonly root: Grid;
    readonly transform = new TheoremPreviewTransform();
    private readonly description = document.createElement("div");
    private readonly status = document.createElement("p");
    private readonly pairs = document.createElement("ol");
    private readonly events = new AbortController();
    private controller?: TheoremBrowserController;
    private ready?: Promise<void>;
    private loadQueue = Promise.resolve();
    private generation = 0;
    private disposed = false;
    private drag?: { id: number; x: number; y: number; lastX: number; lastY: number; moved: boolean };
    private suppressClick = false;

    constructor(readonly host: HTMLElement) {
        this.env.readOnly = true;
        this.plane = new Plane(this.env);
        this.root = $grid({ columns: "720px", rows: "360px", children: [this.plane.canvas_block] });
        this.host.hidden = true;
        this.host.classList.add("theorem-preview");
        Object.assign(this.host.style, { position: "absolute", background: "#003000", color: "white", padding: "12px", border: "1px solid #9db59d", boxSizing: "content-box" });
        const controls = document.createElement("div");
        controls.append(this.button("上下反転", () => { this.transform.flipVertical(); this.updateTransform(); }),
            this.button("左右反転", () => { this.transform.flipHorizontal(); this.updateTransform(); }),
            this.button("表示をリセット", () => { this.transform.reset(); this.updateTransform(); }),
            this.button("作図画面へ", () => this.controller?.drawingEnv.root?.div.scrollIntoView({ block: "start", inline: "nearest" })),
            this.button("対応指定を終了", () => this.controller?.closePreview()));
        const help = document.createElement("p");
        help.textContent = "定理側の寸法記号・角度・点をクリックし、作図側の同じ種類をクリックしてください。画面のドラッグで中央を軸に回転します。";
        this.status.setAttribute("role", "status");
        this.host.append(this.description, controls, help, this.root.div, this.status, this.pairs);
        Object.assign(this.root.div.style, { position: "relative", overflow: "hidden", border: "0", padding: "0", touchAction: "none" });
        Object.assign(this.plane.canvas_block.div.style, { position: "absolute", left: "0", top: "0", border: "0", padding: "0", transformOrigin: "50% 50%" });
        this.env.canvasPixelFromEvent = event => {
            const rect = this.root.div.getBoundingClientRect();
            return this.transform.fromScreen(new Vec2(event.clientX - rect.left, event.clientY - rect.top), this.root.div.clientWidth, this.root.div.clientHeight);
        };
        const signal = this.events.signal;
        this.root.div.addEventListener("pointerdown", event => {
            if (event.button !== 0 || !event.isPrimary) return;
            this.suppressClick = false;
            this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false };
        }, { capture: true, signal });
        this.root.div.addEventListener("pointermove", event => this.rotateDrag(event), { capture: true, signal });
        const endDrag = (event: PointerEvent): void => {
            if (this.drag?.id !== event.pointerId) return;
            this.suppressClick = this.drag.moved;
            this.drag = undefined;
            if (this.root.div.hasPointerCapture(event.pointerId)) this.root.div.releasePointerCapture(event.pointerId);
        };
        window.addEventListener("pointerup", endDrag, { capture: true, signal });
        window.addEventListener("pointercancel", endDrag, { capture: true, signal });
        window.addEventListener("blur", () => this.cancelDrag(), { signal });
        this.root.div.addEventListener("click", event => {
            if (!this.suppressClick) return;
            this.suppressClick = false;
            event.preventDefault(); event.stopImmediatePropagation();
        }, { capture: true, signal });
        window.addEventListener("resize", () => { requestAnimationFrame(() => { if (!this.disposed && !this.host.hidden) this.layout(); }); }, { signal });
    }

    connect(controller: TheoremBrowserController): void { this.controller = controller; }

    private button(text: string, action: () => void): HTMLButtonElement {
        const button = document.createElement("button");
        button.type = "button"; button.textContent = text; button.style.margin = "4px";
        button.addEventListener("click", action, { signal: this.events.signal });
        return button;
    }

    private rotateDrag(event: PointerEvent): void {
        const drag = this.drag;
        if (!drag || drag.id !== event.pointerId) return;
        if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return;
        if (!drag.moved) this.root.div.setPointerCapture(event.pointerId);
        drag.moved = true;
        const rect = this.root.div.getBoundingClientRect(), cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
        const before = new Vec2(drag.lastX - cx, drag.lastY - cy), after = new Vec2(event.clientX - cx, event.clientY - cy);
        const angle = Math.min(before.len2(), after.len2()) < 64
            ? (event.clientX - drag.lastX) * Math.PI / 360
            : Math.atan2(before.x * after.y - before.y * after.x, before.x * after.x + before.y * after.y);
        this.transform.rotate(angle);
        drag.lastX = event.clientX; drag.lastY = event.clientY;
        this.updateTransform();
        event.preventDefault(); event.stopPropagation();
    }

    private updateTransform(): void {
        this.plane.canvas_block.div.style.transform = this.transform.css(this.root.div.clientWidth, this.root.div.clientHeight);
    }

    private layout(): void {
        const width = Math.min(720, Math.max(280, window.innerWidth - 48)), height = width / 2;
        this.host.style.width = `${width}px`;
        for (const element of [this.root.div, this.plane.canvas_block.div]) { element.style.width = `${width}px`; element.style.height = `${height}px`; }
        const source = this.controller?.drawingEnv.root?.div.getBoundingClientRect();
        const fitsRight = source && window.innerWidth - source.right >= width + 40;
        this.host.style.left = `${window.scrollX + (fitsRight ? source.right + 16 : Math.max(12, source?.left ?? 12))}px`;
        this.host.style.top = `${window.scrollY + (fitsRight ? source.top : (source?.bottom ?? 0) + 16)}px`;
        this.env.view?.resizeCanvas();
        this.updateTransform();
    }

    /** 専用Envだけへ開始図形を復元する。非同期表示は順に実行し、古い要求は表示しない。 */
    show(theorem: TheoremDocumentJSON): Promise<void> {
        const generation = ++this.generation;
        const action = this.loadQueue.catch(() => {}).then(async () => {
            if (this.disposed || generation !== this.generation) return;
            this.transform.reset();
            this.host.hidden = false;
            this.layout();
            this.ready ??= initPlane(this.env, this.plane, this.root);
            await this.ready;
            if (this.disposed || generation !== this.generation) return;
            await loadShapesJSON(this.env, theorem.start.drawing);
            if (this.disposed || generation !== this.generation) return;
            const title = document.createElement("h2"), explanation = document.createElement("p"), formula = document.createElement("pre");
            title.textContent = theorem.name; explanation.textContent = theorem.description; formula.textContent = theorem.start.claim.formula;
            formula.style.whiteSpace = "pre-wrap";
            this.description.replaceChildren(title, explanation, formula);
            // ラベル自体の編集イベントを通さず、下のcanvasで図形を選択する。
            for (const label of this.plane.canvas_block.div.querySelectorAll<HTMLElement>(".tex_div, .selectable_tex")) label.style.pointerEvents = "none";
            this.layout();
        });
        this.loadQueue = action;
        return action;
    }

    update(): void {
        if (!this.controller) return;
        const pending = this.controller.pendingTheoremTarget;
        this.status.textContent = this.controller.errorMessage ?? (pending ? `定理側 [${pending.id}] を選択中です。作図側をクリックしてください。` : "定理側の対象を選んでください。");
        this.pairs.replaceChildren(...this.controller.correspondences.map(pair => {
            const item = document.createElement("li");
            item.append(`${pair.kind === "point" ? "点" : pair.kind === "angle" ? "角度" : "寸法記号"}: 定理 [${pair.theoremId}] → 作図 [${pair.drawingId}] `,
                this.button("解除", () => this.controller?.removeCorrespondence(pair.theoremId)));
            return item;
        }));
    }

    private cancelDrag(): void {
        const drag = this.drag;
        this.drag = undefined;
        if (drag && this.root.div.hasPointerCapture(drag.id)) this.root.div.releasePointerCapture(drag.id);
    }
    hide(): void { this.generation++; this.cancelDrag(); this.host.hidden = true; }
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true; this.hide(); this.events.abort();
        if (this.ready) void this.ready.then(() => this.env.dispose(), () => this.env.dispose());
        else this.env.dispose();
        this.host.remove();
    }
}
