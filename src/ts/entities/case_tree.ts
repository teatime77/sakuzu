/**
 * @file plane/ts/entities/case_tree.ts
 * @brief 場合分けの木構造モデル、状態集約、およびキャンバス右上への描画・ヒットテストを管理する。
 */
import { Vec2 } from "@i18n";
import { bgColor, fgColor } from "../core/display_settings";
import { assumptionColor, provedColor } from "../core/display_settings";

/**
 * @brief 場合分けの分岐種別を表す。
 */
export type CaseBranchKind =
    | "root"
    | "on_circle"
    | "inside_circle"
    | "outside_circle"
    | "on_line"
    | "half_plane_pos"
    | "half_plane_neg";

/**
 * @brief 場合分けノードの証明状態を表す。
 */
export type CaseNodeStatus = "open" | "proved" | "rejected";

/**
 * @brief 場合分け木の1ノードを表す。
 */
export class CaseNode {
    /**
     * @brief ノードを一意に識別するID。
     */
    readonly id : string;
    /**
     * @brief 親ノード。ルートの場合はundefined。
     */
    readonly parent : CaseNode | undefined;
    /**
     * @brief 子ノードの配列（0個または3個）。
     */
    readonly children : CaseNode[] = [];
    /**
     * @brief このノードの分岐種別。
     */
    readonly branchKind : CaseBranchKind;
    /**
     * @brief このノードの証明状態。
     */
    status : CaseNodeStatus = "open";
    /**
     * @brief このノードに対応する完全な操作列JSONスナップショット。
     */
    operationsJson : any[];

    /**
     * @brief 場合分けノードを初期化する。
     * @param id ノードID。
     * @param branchKind 分岐種別。
     * @param operationsJson 操作列JSON。
     * @param parent 親ノード。
     */
    constructor(id : string, branchKind : CaseBranchKind, operationsJson : any[], parent? : CaseNode){
        this.id = id;
        this.branchKind = branchKind;
        this.operationsJson = operationsJson;
        this.parent = parent;
    }
}

/**
 * @brief キャンバス上に配置されたノードの描画位置を表す。
 */
interface NodeLayout {
    /**
     * @brief 対象のノード。
     */
    readonly node : CaseNode;
    /**
     * @brief 中心のピクセルX座標。
     */
    readonly x : number;
    /**
     * @brief 中心のピクセルY座標。
     */
    readonly y : number;
    /**
     * @brief ノード円の半径（px）。
     */
    readonly radius : number;
}

/**
 * @brief 分岐生成時の各子ノード仕様を表す。
 */
export interface CaseBranchSpec {
    /**
     * @brief 分岐種別。
     */
    readonly branchKind : CaseBranchKind;
    /**
     * @brief 親操作列の末尾へ追加する操作JSON配列。
     */
    readonly extraOpsJson : any[];
}

/**
 * @brief 場合分けの木構造全体を管理する。
 */
export class CaseTree {
    /**
     * @brief 木のルートノード。
     */
    root : CaseNode;
    /**
     * @brief 現在表示・編集中のノード。
     */
    current : CaseNode;
    /**
     * @brief ケース切り替え中の再入防止フラグ。
     */
    isSwitching : boolean = false;
    /**
     * @brief 直近の描画で計算したノード配置一覧。
     */
    private layouts : NodeLayout[] = [];

    /**
     * @brief 場合分け木を初期化する。
     */
    constructor(){
        this.root = new CaseNode("root", "root", []);
        this.current = this.root;
    }

    /**
     * @brief 木構造を初期状態へ戻す。
     */
    reset() : void {
        this.root = new CaseNode("root", "root", []);
        this.current = this.root;
        this.layouts = [];
    }

    /**
     * @brief 分岐が1回以上発生しているか調べる。
     * @return ルートに子があればtrue。
     */
    hasBranches() : boolean {
        return this.root.children.length > 0;
    }

    /**
     * @brief 指定IDのノードを木全体から検索する。
     * @param id 検索するノードID。
     * @return 見つかったノード。存在しない場合はundefined。
     */
    findNode(id : string) : CaseNode | undefined {
        const stack : CaseNode[] = [this.root];
        while(stack.length > 0){
            const node = stack.pop()!;
            if(node.id == id){
                return node;
            }
            for(const child of node.children){
                stack.push(child);
            }
        }
        return undefined;
    }

    /**
     * @brief 現在ノードの操作列スナップショットを保存する。
     * @param opsJson 操作列JSON配列。
     */
    saveCurrentOperations(opsJson : any[]) : void {
        this.current.operationsJson = opsJson;
    }

    /**
     * @brief 現在の葉ノードを分岐させ、最初の子ノードをアクティブにする。
     * @param baseOpsJson 親ノードまでの操作列JSON。
     * @param specs 生成する各子ノードの仕様配列。
     * @return 新しくアクティブになった最初の子ノード。
     */
    splitCurrent(baseOpsJson : any[], specs : CaseBranchSpec[]) : CaseNode {
        this.current.operationsJson = baseOpsJson.slice();
        this.current.children.length = 0;

        for(let i = 0; i < specs.length; i++){
            const spec = specs[i];
            const childId = this.current.id == "root" ? `${i}` : `${this.current.id}-${i}`;
            const childOps = baseOpsJson.concat(spec.extraOpsJson);
            const child = new CaseNode(childId, spec.branchKind, childOps, this.current);
            this.current.children.push(child);
        }

        this.current = this.current.children[0];
        return this.current;
    }

    /**
     * @brief 指定ノードの状態を更新し、親ノードへボトムアップに集約する。
     * @param node 更新対象のノード。
     * @param status 新しい状態。
     */
    setNodeStatus(node : CaseNode, status : CaseNodeStatus) : void {
        node.status = status;
        this.propagateUp(node.parent);
    }

    /**
     * @brief 子ノード群の状態から親ノードの状態を再計算して上へ伝播する。
     * @param node 再計算する親ノード。
     */
    private propagateUp(node : CaseNode | undefined) : void {
        while(node != undefined){
            const children = node.children;
            if(children.length == 0){
                break;
            }

            const allRejected = children.every(
                /**
                 * @brief すべて棄却済みか調べる。
                 * @param c 子ノード。
                 * @return 棄却済みならtrue。
                 */
                c => c.status == "rejected");
            const allClosed = children.every(
                /**
                 * @brief すべて完了または棄却済みか調べる。
                 * @param c 子ノード。
                 * @return 完了または棄却済みならtrue。
                 */
                c => c.status != "open");
            const openChildren = children.filter(
                /**
                 * @brief 未完了の子ノードのみ残す。
                 * @param c 子ノード。
                 * @return 未完了ならtrue。
                 */
                c => c.status == "open");

            if(allRejected){
                node.status = "rejected";
            }
            else if(allClosed){
                node.status = "proved";
            }
            else if(children.length == 3 && openChildren.length == 1
                && children.filter(
                    /**
                     * @brief 棄却済みの子ノードのみ残す。
                     * @param c 子ノード。
                     * @return 棄却済みならtrue。
                     */
                    c => c.status == "rejected").length == 2){
                // 3分岐のうち2つが棄却された場合、残る1ケースが唯一成立するため確定する。
                openChildren[0].status = "proved";
                node.status = "proved";
            }
            else{
                node.status = "open";
            }

            node = node.parent;
        }
    }

    /**
     * @brief 未完了（open）の葉ノードを深さ優先で検索する。
     * @return 見つかった未完了葉ノード。すべて完了していればundefined。
     */
    findNextOpenLeaf() : CaseNode | undefined {
        const search = (node : CaseNode) : CaseNode | undefined => {
            if(node.children.length == 0){
                return node.status == "open" ? node : undefined;
            }
            for(const child of node.children){
                const found = search(child);
                if(found != undefined){
                    return found;
                }
            }
            return undefined;
        };
        return search(this.root);
    }

    /**
     * @brief 指定ピクセル座標が木構造のノード円内にあるか調べる。
     * @param pix キャンバス内のピクセル座標。
     * @return ヒットしたノード。ヒットしなければundefined。
     */
    hitTest(pix : Vec2) : CaseNode | undefined {
        for(const item of this.layouts){
            const dx = pix.x - item.x;
            const dy = pix.y - item.y;
            if(dx * dx + dy * dy <= (item.radius + 4) * (item.radius + 4)){
                return item.node;
            }
        }
        return undefined;
    }

    /**
     * @brief 場合分けの木構造をキャンバス右上へ描画する。
     * @param ctx 描画対象の2Dコンテキスト。
     * @param canvasWidth キャンバスの幅（px）。
     */
    draw(ctx : CanvasRenderingContext2D, canvasWidth : number) : void {
        this.layouts = [];
        if(!this.hasBranches()){
            return;
        }

        // 各ノードの葉スロット幅を計算して座標を割り当てる。
        const nodeRadius = 11;
        const colGap = 32;
        const rowGap = 34;
        const padX = 18;
        const padY = 18;
        const margin = 14;

        let leafCount = 0;
        let maxDepth = 0;
        const rawPos = new Map<CaseNode, { x : number, y : number }>();

        const layoutNode = (node : CaseNode, depth : number) : number => {
            maxDepth = Math.max(maxDepth, depth);
            if(node.children.length == 0){
                const x = leafCount * colGap;
                leafCount++;
                rawPos.set(node, { x, y : depth * rowGap });
                return x;
            }

            let sumX = 0;
            for(const child of node.children){
                sumX += layoutNode(child, depth + 1);
            }
            const x = sumX / node.children.length;
            rawPos.set(node, { x, y : depth * rowGap });
            return x;
        };

        layoutNode(this.root, 0);

        const contentW = Math.max(1, leafCount - 1) * colGap;
        const contentH = maxDepth * rowGap;
        const boxW = contentW + padX * 2;
        const boxH = contentH + padY * 2;
        const boxX = canvasWidth - boxW - margin;
        const boxY = margin;

        ctx.save();
        ctx.fillStyle = bgColor;
        ctx.fillRect(boxX, boxY, boxW, boxH);
        ctx.strokeStyle = "#7a7a7a";
        ctx.lineWidth = 3;
        ctx.strokeRect(boxX, boxY, boxW, boxH);

        // 親子を結ぶ線を描画する。
        const drawEdges = (node : CaseNode) : void => {
            const p = rawPos.get(node)!;
            const px = boxX + padX + p.x;
            const py = boxY + padY + p.y;
            for(const child of node.children){
                const c = rawPos.get(child)!;
                const cx = boxX + padX + c.x;
                const cy = boxY + padY + c.y;
                ctx.strokeStyle = "#aaaaaa";
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(px, py);
                ctx.lineTo(cx, cy);
                ctx.stroke();
                drawEdges(child);
            }
        };
        drawEdges(this.root);

        // 各ノード円と状態マークを描画する。
        for(const [node, pos] of rawPos.entries()){
            const nx = boxX + padX + pos.x;
            const ny = boxY + padY + pos.y;
            this.layouts.push({ node, x : nx, y : ny, radius : nodeRadius });

            ctx.beginPath();
            ctx.arc(nx, ny, nodeRadius, 0, Math.PI * 2);

            if(node.status == "proved"){
                ctx.fillStyle = provedColor;
            }
            else if(node.status == "rejected"){
                ctx.fillStyle = "#444444";
            }
            else{
                ctx.fillStyle = bgColor;
            }
            ctx.fill();

            ctx.strokeStyle = node == this.current ? assumptionColor : fgColor;
            ctx.lineWidth = node == this.current ? 3.5 : 2;
            ctx.stroke();

            // 棄却ノードには×印を描画する。
            if(node.status == "rejected"){
                const r = nodeRadius * 0.5;
                ctx.strokeStyle = "#cccccc";
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(nx - r, ny - r);
                ctx.lineTo(nx + r, ny + r);
                ctx.moveTo(nx + r, ny - r);
                ctx.lineTo(nx - r, ny + r);
                ctx.stroke();
            }
        }

        ctx.restore();
    }
}
