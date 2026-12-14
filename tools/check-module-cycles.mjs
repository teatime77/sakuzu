import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

// TypeScriptの型だけの依存を除き、実際に出力されるimport/exportを確認する。
const root = process.cwd();
// 既定では作図モジュールを対象とする。引数に「.」を渡すとプロジェクト全体を対象にする。
const scope = path.resolve(root, process.argv[2] ?? "plane/ts");
const configPath = ts.findConfigFile(root, ts.sys.fileExists);
if (configPath === undefined) throw new Error("tsconfig.json was not found.");
const config = ts.readConfigFile(configPath, ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(configPath));
const projectFiles = new Set(parsed.fileNames.map(file => path.resolve(file)));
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
let nextIndex = 0;
const indices = new Map();
const low = new Map();
const stack = [];
const active = new Set();
const cycles = [];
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

const label = file => path.relative(root, file).replaceAll("\\", "/");
const scopedCycles = cycles.filter(group => group.some(file => file === scope || file.startsWith(scope + path.sep)));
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
