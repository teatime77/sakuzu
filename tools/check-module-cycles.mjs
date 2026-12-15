/**
 * TypeScriptの実行時import/exportを解析し、指定範囲を含む強連結成分を循環参照として報告する。
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

// TypeScriptの型だけの依存を除き、実際に出力されるimport/exportを確認する。
/**
 * 処理の起点となるルート。
 */
const root = process.cwd();
// 既定では作図モジュールを対象とする。引数に「.」を渡すとプロジェクト全体を対象にする。
/**
 * 循環参照を報告する対象範囲の絶対パス。
 */
const scope = path.resolve(root, process.argv[2] ?? "plane/ts");
/**
 * 解析対象のTypeScript設定ファイルのパス。
 */
const configPath = ts.findConfigFile(root, ts.sys.fileExists);
if (configPath === undefined) throw new Error("tsconfig.json was not found.");
/**
 * 読み込んだTypeScript設定の生データ。
 */
const config = ts.readConfigFile(configPath, ts.sys.readFile);
/**
 * 設定から解決した対象ソースとコンパイラー設定。
 */
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(configPath));
/**
 * プロジェクト内で依存解析するソースの絶対パス集合。
 */
const projectFiles = new Set(parsed.fileNames.map(file => path.resolve(file)));
/**
 * 各ソースから実行時に参照するソースへの隣接表。
 */
const graph = new Map();

for (const file of projectFiles) {
    const emitted = ts.transpileModule(fs.readFileSync(file, "utf8"), {
        fileName: file,
        compilerOptions: { ...parsed.options, noEmit: false, module: ts.ModuleKind.ESNext }
    }).outputText;
    const source = ts.createSourceFile(file + ".js", emitted, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const dependencies = new Set();
    for (const statement of source.statements) {
        if ((!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement))
            || statement.moduleSpecifier === undefined
            || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
        const resolved = ts.resolveModuleName(statement.moduleSpecifier.text, file, parsed.options, ts.sys).resolvedModule;
        if (resolved !== undefined && projectFiles.has(path.resolve(resolved.resolvedFileName))) {
            dependencies.add(path.resolve(resolved.resolvedFileName));
        }
    }
    graph.set(file, dependencies);
}

// Tarjan法で、相互に参照できるモジュールのまとまりを検出する。
/**
 * 次に訪問するソースへ割り当てる探索番号。
 */
let nextIndex = 0;
/**
 * 深さ優先探索で各ソースへ割り当てた訪問番号。
 */
const indices = new Map();
/**
 * 探索中の辺で到達できる最小の訪問番号。
 */
const low = new Map();
/**
 * 強連結成分の確定を待っているソースのスタック。
 */
const stack = [];
/**
 * 現在スタックに含まれるソースの集合。
 */
const active = new Set();
/**
 * 検出した循環参照のソース群。
 */
const cycles = [];
/**
 * Tarjan法で隣接先を探索し、循環参照を構成する強連結成分を取り出す。
 */
function visit(file) {
    indices.set(file, nextIndex);
    low.set(file, nextIndex++);
    stack.push(file);
    active.add(file);
    for (const dependency of graph.get(file)) {
        if (!indices.has(dependency)) {
            visit(dependency);
            low.set(file, Math.min(low.get(file), low.get(dependency)));
        } else if (active.has(dependency)) {
            low.set(file, Math.min(low.get(file), indices.get(dependency)));
        }
    }
    if (low.get(file) !== indices.get(file)) return;
    const group = [];
    let member;
    do {
        member = stack.pop();
        active.delete(member);
        group.push(member);
    } while (member !== file);
    if (group.length > 1 || graph.get(file).has(file)) cycles.push(group);
}
for (const file of graph.keys()) if (!indices.has(file)) visit(file);

/**
 * 表示用にルート相対パスへ変換し、区切りを/へそろえる。
 */
const label = file => path.relative(root, file).replaceAll("\\", "/");
/**
 * 指定した解析範囲のソースを含む循環参照だけの一覧。
 */
const scopedCycles = cycles.filter(group => group.some(file => file === scope || file.startsWith(scope + path.sep)));
/**
 * 結果の表示に使う解析範囲の相対パス。
 */
const scopeLabel = label(scope) || ".";
if (scopedCycles.length === 0) {
    console.log(`No runtime module cycles involving ${scopeLabel} (${graph.size} project TypeScript files inspected).`);
} else {
    for (const group of scopedCycles) {
        console.error("Runtime module cycle group:");
        const members = new Set(group);
        for (const file of group.sort()) {
            const dependencies = [...graph.get(file)].filter(dependency => members.has(dependency));
            console.error(`  ${label(file)} -> ${dependencies.map(label).join(", ")}`);
        }
    }
    process.exitCode = 1;
}
