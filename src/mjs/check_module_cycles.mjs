/**
 * @file src/mjs/check_module_cycles.mjs
 * @brief TypeScriptの実行時import/export依存グラフから循環依存を検出するスクリプト。
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

// TypeScriptの型だけの依存を除き、実際に出力されるimport/exportを確認する。
/**
 * @brief プロジェクトのルートディレクトリ。
 */
const root = process.cwd();
/**
 * @brief 検査対象スコープの絶対パス。既定ではsrc/ts、引数に「.」を渡すとプロジェクト全体を対象とする。
 */
const scope = path.resolve(root, process.argv[2] ?? "src/ts");
/**
 * @brief 検出されたtsconfig.jsonのパス。
 */
const configPath = ts.findConfigFile(root, ts.sys.fileExists);
if (configPath === undefined) {
    throw new Error("tsconfig.json was not found.");
}
/**
 * @brief tsconfig.jsonの読み込み結果。
 */
const config = ts.readConfigFile(configPath, ts.sys.readFile);
/**
 * @brief パース済みのTypeScriptプロジェクト設定。
 */
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(configPath));
/**
 * @brief プロジェクトに含まれる全TypeScriptファイルの絶対パス集合。
 */
const projectFiles = new Set(parsed.fileNames.map(file => path.resolve(file)));
/**
 * @brief 各ファイルから実行時依存先ファイル集合への有向グラフ。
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
 * @brief Tarjan法で割り当てる次に使用する訪問番号。
 */
let nextIndex = 0;
/**
 * @brief 各ファイルの訪問番号マップ。
 */
const indices = new Map();
/**
 * @brief 各ファイルのlowlink値マップ。
 */
const low = new Map();
/**
 * @brief Tarjan法の探索スタック。
 */
const stack = [];
/**
 * @brief 現在スタック上に存在するファイル集合。
 */
const active = new Set();
/**
 * @brief 検出された循環依存グループの一覧。
 */
const cycles = [];

/**
 * @brief Tarjan法で指定ファイルを起点に強連結成分を探索する。
 * @param {string} file 探索対象のファイル絶対パス。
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
        }
        else if (active.has(dependency)) {
            low.set(file, Math.min(low.get(file), indices.get(dependency)));
        }
    }
    if (low.get(file) !== indices.get(file)) {
        return;
    }
    const group = [];
    let member;
    do {
        member = stack.pop();
        active.delete(member);
        group.push(member);
    } while (member !== file);
    if (group.length > 1 || graph.get(file).has(file)) {
        cycles.push(group);
    }
}
for (const file of graph.keys()) {
    if (!indices.has(file)) {
        visit(file);
    }
}

/**
 * @brief 絶対パスをルート相対のPOSIXパス表記へ変換する。
 * @param {string} file 変換対象の絶対パス。
 * @return {string} ルート相対パス。
 */
const label = file => path.relative(root, file).replaceAll("\\", "/");
/**
 * @brief 指定スコープ内のファイルを含む循環依存グループ一覧。
 */
const scopedCycles = cycles.filter(group => group.some(file => file === scope || file.startsWith(scope + path.sep)));
/**
 * @brief ログ出力用のスコープ表示名。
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
