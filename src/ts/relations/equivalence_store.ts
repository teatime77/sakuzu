/**
 * @file src/ts/relations/equivalence_store.ts
 * @brief 変更履歴（relationLogs）に対応した汎用同値類ストアと二部同値類ストアを提供する。
 */
import type { Env } from "../core/env";
import { TrackedArray, TrackedSet } from "./relation_history";

/**
 * @brief 二部同値類ストア内での要素の所属位置を表す。
 */
export interface BipartiteLocation<T> {
    /**
     * @brief 要素が属する二部ペア。
     */
    readonly pair: [TrackedSet<T>, TrackedSet<T>];
    /**
     * @brief 要素が属する側の添字（0または1）。
     */
    readonly side: 0 | 1;
}

/**
 * @brief 変更履歴に対応した汎用同値類ストアを表す。
 * @details 内部表現としてTrackedArray<TrackedSet<T>>を所有し、Undo/Redo記録と既存参照の互換性を維持する。
 */
export class EquivalenceStore<T> {
    /**
     * @brief 同値類グループの配列。
     */
    readonly groups: TrackedArray<TrackedSet<T>>;
    /**
     * @brief 所属する作図環境。
     */
    private readonly env: Env;
    /**
     * @brief 2要素の同一性判定関数。
     */
    private readonly equals: (a: T, b: T) => boolean;
    /**
     * @brief 既定の参照等価以外を使うかどうかのフラグ。
     */
    private readonly useCustomEquals: boolean;

    /**
     * @brief 汎用同値類ストアを初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param equals カスタム同一性判定関数。省略時は厳密等価（===）を用いる。
     */
    constructor(env: Env, equals?: (a: T, b: T) => boolean) {
        this.env = env;
        this.groups = new TrackedArray<TrackedSet<T>>(env);
        this.useCustomEquals = equals !== undefined;
        this.equals = equals ?? ((a: T, b: T): boolean => {
            return a === b;
        });
    }

    /**
     * @brief すべての同値類グループを空にする。
     */
    clear(): void {
        this.groups.clear();
    }

    /**
     * @brief 指定集合に要素が含まれるか調べる。
     * @param group 検査対象の集合。
     * @param item 検査対象の要素。
     * @return 含まれていればtrue、それ以外はfalse。
     */
    private groupContains(group: TrackedSet<T>, item: T): boolean {
        if (group.has(item)) {
            return true;
        }
        if (!this.useCustomEquals) {
            return false;
        }
        for (const member of group) {
            if (this.equals(member, item)) {
                return true;
            }
        }
        return false;
    }

    /**
     * @brief 指定要素が所属する同値類グループを検索する。
     * @param item 検索対象の要素。
     * @return 所属する集合。未登録の場合はundefined。
     */
    findGroup(item: T): TrackedSet<T> | undefined {
        for (const group of this.groups) {
            if (this.groupContains(group, item)) {
                return group;
            }
        }
        return undefined;
    }

    /**
     * @brief 2要素を同じ同値類へ統合する。複数グループに跨る場合は自動マージする。
     * @param a 一方の要素。
     * @param b 他方の要素。
     */
    unite(a: T, b: T): void {
        if (this.equals(a, b)) {
            return;
        }

        const matched: TrackedSet<T>[] = [];
        for (const group of this.groups) {
            if (this.groupContains(group, a) || this.groupContains(group, b)) {
                matched.push(group);
            }
        }

        if (matched.length === 0) {
            this.groups.push(new TrackedSet<T>(this.env, [a, b]));
            return;
        }

        const target = matched[0];
        if (matched.length > 1) {
            for (let i = 1; i < matched.length; i++) {
                for (const item of matched[i]) {
                    target.add(item);
                }
                this.groups.remove(matched[i]);
            }
        }
        target.add(a);
        target.add(b);
    }

    /**
     * @brief 2要素が同一または同じ同値類に属するか判定する。
     * @param a 一方の要素。
     * @param b 他方の要素。
     * @return 同値であればtrue、それ以外はfalse。
     */
    areEquivalent(a: T, b: T): boolean {
        if (this.equals(a, b)) {
            return true;
        }

        for (const group of this.groups) {
            if (this.groupContains(group, a)) {
                return this.groupContains(group, b);
            }
        }
        return false;
    }

    /**
     * @brief 全同値類から順序なしペア一覧を重複なく列挙する。
     * @param filter 対象要素を絞り込む述語関数。省略時は全要素を対象とする。
     * @return 順序なしペアの配列。
     */
    enumeratePairs(filter?: (item: T) => boolean): [T, T][] {
        const result: [T, T][] = [];
        for (const group of this.groups) {
            const members = Array.from(group);
            for (let i = 0; i < members.length; i++) {
                const a = members[i];
                if (filter !== undefined && !filter(a)) {
                    continue;
                }
                for (let j = i + 1; j < members.length; j++) {
                    const b = members[j];
                    if (filter !== undefined && !filter(b)) {
                        continue;
                    }
                    result.push([a, b]);
                }
            }
        }
        return result;
    }
}

/**
 * @brief 対立関係（垂直・補角）と同値関係（平行・等角）を同時に管理する二部同値類ストアを表す。
 * @details 内部表現としてTrackedArray<[TrackedSet<T>, TrackedSet<T>]>を所有し、2つの独立した二部ペア間のマージにも対応する。
 */
export class BipartiteEquivalenceStore<T> {
    /**
     * @brief 二部同値類ペアの配列。
     */
    readonly pairs: TrackedArray<[TrackedSet<T>, TrackedSet<T>]>;
    /**
     * @brief 所属する作図環境。
     */
    private readonly env: Env;

    /**
     * @brief 二部同値類ストアを初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(env: Env) {
        this.env = env;
        this.pairs = new TrackedArray<[TrackedSet<T>, TrackedSet<T>]>(env);
    }

    /**
     * @brief すべての二部ペアを空にする。
     */
    clear(): void {
        this.pairs.clear();
    }

    /**
     * @brief 要素が所属するペアと側番号（0または1）を検索する。
     * @param item 検索対象の要素。
     * @return 所属位置。未登録の場合はundefined。
     */
    locate(item: T): BipartiteLocation<T> | undefined {
        for (const pair of this.pairs) {
            if (pair[0].has(item)) {
                return { pair, side: 0 };
            }
            if (pair[1].has(item)) {
                return { pair, side: 1 };
            }
        }
        return undefined;
    }

    /**
     * @brief 2要素を同じ側（平行・等角）へ統合する。
     * @param a 一方の要素。
     * @param b 他方の要素。
     * @return 既に同一ペアの反対側同士だった場合はそのペア、それ以外はundefined。
     */
    uniteSameSide(a: T, b: T): [TrackedSet<T>, TrackedSet<T>] | undefined {
        if (a === b) {
            return undefined;
        }

        const locA = this.locate(a);
        const locB = this.locate(b);

        if (locA === undefined && locB === undefined) {
            this.pairs.push([new TrackedSet<T>(this.env, [a, b]), new TrackedSet<T>(this.env)]);
            return undefined;
        }

        if (locA !== undefined && locB === undefined) {
            locA.pair[locA.side].add(b);
            return undefined;
        }

        if (locA === undefined && locB !== undefined) {
            locB.pair[locB.side].add(a);
            return undefined;
        }

        const resolvedA = locA!;
        const resolvedB = locB!;
        if (resolvedA.pair === resolvedB.pair) {
            if (resolvedA.side === resolvedB.side) {
                return undefined;
            }
            return resolvedA.pair;
        }

        // 異なる2つの二部ペアを対応する側同士で統合する。
        const otherSideA = (1 - resolvedA.side) as 0 | 1;
        const otherSideB = (1 - resolvedB.side) as 0 | 1;
        for (const item of resolvedB.pair[resolvedB.side]) {
            resolvedA.pair[resolvedA.side].add(item);
        }
        for (const item of resolvedB.pair[otherSideB]) {
            resolvedA.pair[otherSideA].add(item);
        }
        this.pairs.remove(resolvedB.pair);
        return undefined;
    }

    /**
     * @brief 2要素を反対側（垂直・補角）へ統合する。
     * @param a 一方の要素。
     * @param b 他方の要素。
     * @return 既に同一ペアの同じ側同士だった場合はそのペア、それ以外はundefined。
     */
    uniteOppositeSide(a: T, b: T): [TrackedSet<T>, TrackedSet<T>] | undefined {
        if (a === b) {
            return undefined;
        }

        const locA = this.locate(a);
        const locB = this.locate(b);

        if (locA === undefined && locB === undefined) {
            this.pairs.push([new TrackedSet<T>(this.env, [a]), new TrackedSet<T>(this.env, [b])]);
            return undefined;
        }

        if (locA !== undefined && locB === undefined) {
            const oppositeA = (1 - locA.side) as 0 | 1;
            locA.pair[oppositeA].add(b);
            return undefined;
        }

        if (locA === undefined && locB !== undefined) {
            const oppositeB = (1 - locB.side) as 0 | 1;
            locB.pair[oppositeB].add(a);
            return undefined;
        }

        const resolvedA = locA!;
        const resolvedB = locB!;
        if (resolvedA.pair === resolvedB.pair) {
            if (resolvedA.side !== resolvedB.side) {
                return undefined;
            }
            return resolvedA.pair;
        }

        // 異なる2つの二部ペアを交差対応（aの側とbの反対側）で統合する。
        const otherSideA = (1 - resolvedA.side) as 0 | 1;
        const otherSideB = (1 - resolvedB.side) as 0 | 1;
        for (const item of resolvedB.pair[resolvedB.side]) {
            resolvedA.pair[otherSideA].add(item);
        }
        for (const item of resolvedB.pair[otherSideB]) {
            resolvedA.pair[resolvedA.side].add(item);
        }
        this.pairs.remove(resolvedB.pair);
        return undefined;
    }

    /**
     * @brief 指定要素と同じ側の集合を取得する。
     * @param item 対象の要素。
     * @return 同じ側の集合。未登録の場合はundefined。
     */
    getSameSide(item: T): TrackedSet<T> | undefined {
        const loc = this.locate(item);
        if (loc === undefined) {
            return undefined;
        }
        return loc.pair[loc.side];
    }

    /**
     * @brief 指定要素と反対側の集合を取得する。
     * @param item 対象の要素。
     * @return 反対側の集合。未登録の場合はundefined。
     */
    getOppositeSide(item: T): TrackedSet<T> | undefined {
        const loc = this.locate(item);
        if (loc === undefined) {
            return undefined;
        }
        const opposite = (1 - loc.side) as 0 | 1;
        return loc.pair[opposite];
    }

    /**
     * @brief 2要素が同一または同じ側に属するか判定する。
     * @param a 一方の要素。
     * @param b 他方の要素。
     * @return 同じ側であればtrue、それ以外はfalse。
     */
    areSameSide(a: T, b: T): boolean {
        if (a === b) {
            return true;
        }
        const sameSet = this.getSameSide(a);
        return sameSet !== undefined && sameSet.has(b);
    }

    /**
     * @brief 2要素が反対側に属するか判定する。
     * @param a 一方の要素。
     * @param b 他方の要素。
     * @return 反対側であればtrue、それ以外はfalse。
     */
    areOppositeSide(a: T, b: T): boolean {
        const oppositeSet = this.getOppositeSide(a);
        return oppositeSet !== undefined && oppositeSet.has(b);
    }

    /**
     * @brief 同じ側の順序なしペア一覧を重複なく列挙する。
     * @param filter 対象要素を絞り込む述語関数。省略時は全要素を対象とする。
     * @return 順序なしペアの配列。
     */
    enumerateSameSidePairs(filter?: (item: T) => boolean): [T, T][] {
        const result: [T, T][] = [];
        for (const [side0, side1] of this.pairs) {
            for (const set of [side0, side1]) {
                const members = Array.from(set);
                for (let i = 0; i < members.length; i++) {
                    const a = members[i];
                    if (filter !== undefined && !filter(a)) {
                        continue;
                    }
                    for (let j = i + 1; j < members.length; j++) {
                        const b = members[j];
                        if (filter !== undefined && !filter(b)) {
                            continue;
                        }
                        result.push([a, b]);
                    }
                }
            }
        }
        return result;
    }

    /**
     * @brief 反対側の順序なしペア一覧を重複なく列挙する。
     * @param filter 対象要素を絞り込む述語関数。省略時は全要素を対象とする。
     * @return 順序なしペアの配列。
     */
    enumerateOppositeSidePairs(filter?: (item: T) => boolean): [T, T][] {
        const result: [T, T][] = [];
        for (const [side0, side1] of this.pairs) {
            for (const a of side0) {
                if (filter !== undefined && !filter(a)) {
                    continue;
                }
                for (const b of side1) {
                    if (filter !== undefined && !filter(b)) {
                        continue;
                    }
                    result.push([a, b]);
                }
            }
        }
        return result;
    }
}
