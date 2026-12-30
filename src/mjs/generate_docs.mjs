#!/usr/bin/env node
/**
 * @file src/mjs/generate_docs.mjs
 * @brief TypeScript Compiler APIとPython astを用いてsrc/配下のDoxygen風HTMLドキュメントを生成する。
 *
 * Usage:
 *   node src/mjs/generate_docs.mjs
 *   node src/mjs/generate_docs.mjs --output work/docs
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/**
 * @brief このスクリプトのファイルパス。
 */
const __filename = fileURLToPath(import.meta.url);
/**
 * @brief このスクリプトの所属ディレクトリ。
 */
const __dirname = path.dirname(__filename);
/**
 * @brief リポジトリのルートディレクトリ絶対パス。
 */
const ROOT_DIR = path.resolve(__dirname, "../..");

/**
 * @brief コマンドライン引数を解析して出力先ディレクトリを決定する。
 * @param {string[]} argv コマンドライン引数配列。
 * @return {{ outputDir: string }} 解析済みオプション。
 */
function parseArgs(argv) {
    let outputDir = path.join(ROOT_DIR, "work/docs");
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === "--output" && argv[i + 1]) {
            outputDir = path.resolve(argv[++i]);
        }
        else if (argv[i] === "--help" || argv[i] === "-h") {
            console.log("Usage: node src/mjs/generate_docs.mjs [--output work/docs]");
            process.exit(0);
        }
    }
    return { outputDir };
}

/**
 * @brief 指定ディレクトリ以下の対象拡張子ファイルを再帰的に収集する。
 * @param {string} dir 探索対象ディレクトリ。
 * @param {string[]} exts 対象拡張子一覧。
 * @param {string[]} out 結果格納先配列。
 * @return {string[]} ソート済み絶対パス一覧。
 */
function walkFiles(dir, exts, out = []) {
    if (!fs.existsSync(dir)) {
        return out;
    }
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
            walkFiles(full, exts, out);
        }
        else if (exts.some((ext) => ent.name.endsWith(ext))) {
            out.push(full);
        }
    }
    return out.sort();
}

/**
 * @brief Doxygenブロックコメント文字列からタグ構造を抽出する。
 * @param {string} raw 生のブロックコメント文字列。
 * @return {{ file: string, brief: string, details: string, params: { name: string, type: string, desc: string }[], returns: string }} 解析済みDoxygen情報。
 */
function parseDoxygenBlock(raw) {
    const result = {
        file: "",
        brief: "",
        details: "",
        params: [],
        returns: "",
    };
    if (!raw) {
        return result;
    }

    const body = raw
        .replace(/^\/\*\*/, "")
        .replace(/\*\/$/, "")
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*\*\s?/, "").trimEnd());

    let currentTag = "brief";
    let currentParam = null;
    const freeLines = [];
    const detailLines = [];
    const briefLines = [];
    const returnLines = [];

    for (const line of body) {
        const trimmed = line.trim();
        const tagMatch = trimmed.match(/^@(\w+)\s*(.*)$/);
        if (tagMatch) {
            const tag = tagMatch[1];
            const rest = tagMatch[2].trim();
            currentParam = null;
            if (tag === "file") {
                result.file = rest;
                currentTag = "file";
            }
            else if (tag === "brief") {
                if (rest) {
                    briefLines.push(rest);
                }
                currentTag = "brief";
            }
            else if (tag === "details") {
                if (rest) {
                    detailLines.push(rest);
                }
                currentTag = "details";
            }
            else if (tag === "param") {
                const typedMatch = rest.match(/^\{([^}]+)\}\s+(\S+)\s*(.*)$/);
                if (typedMatch) {
                    currentParam = { type: typedMatch[1].trim(), name: typedMatch[2].trim(), desc: typedMatch[3].trim() };
                }
                else {
                    const plainMatch = rest.match(/^(\S+)\s*(.*)$/);
                    currentParam = plainMatch
                        ? { type: "", name: plainMatch[1].trim(), desc: plainMatch[2].trim() }
                        : { type: "", name: "", desc: rest };
                }
                result.params.push(currentParam);
                currentTag = "param";
            }
            else if (tag === "return" || tag === "returns") {
                const typedRet = rest.match(/^\{([^}]+)\}\s*(.*)$/);
                if (typedRet) {
                    returnLines.push(`${typedRet[2].trim()} (${typedRet[1].trim()})`.trim());
                }
                else if (rest) {
                    returnLines.push(rest);
                }
                currentTag = "return";
            }
            else {
                currentTag = "other";
            }
            continue;
        }

        if (!trimmed) {
            if (currentTag === "details" && detailLines.length > 0) {
                detailLines.push("");
            }
            continue;
        }

        if (currentTag === "brief") {
            briefLines.push(trimmed);
        }
        else if (currentTag === "details") {
            detailLines.push(trimmed);
        }
        else if (currentTag === "param" && currentParam) {
            currentParam.desc = currentParam.desc ? `${currentParam.desc} ${trimmed}` : trimmed;
        }
        else if (currentTag === "return") {
            returnLines.push(trimmed);
        }
        else if (currentTag === "file") {
            freeLines.push(trimmed);
        }
    }

    result.brief = briefLines.join(" ").trim();
    const extraDetails = [...detailLines, ...freeLines].join("\n").trim();
    result.details = extraDetails;
    result.returns = returnLines.join(" ").trim();
    return result;
}

/**
 * @brief ASTノード直前のDoxygenコメントまたは末尾の///<コメントを取得して解析する。
 * @param {ts.SourceFile} sf 対象ソースファイルAST。
 * @param {string} text ソース全文。
 * @param {string[]} lines 行配列。
 * @param {ts.Node} node 対象ASTノード。
 * @return {{ file: string, brief: string, details: string, params: { name: string, type: string, desc: string }[], returns: string }} 解析済みDoxygen情報。
 */
function extractNodeDoc(sf, text, lines, node) {
    const leading = text.slice(node.getFullStart(), node.getStart(sf));
    const blocks = leading.match(/\/\*\*[\s\S]*?\*\//g);
    if (blocks && blocks.length > 0) {
        return parseDoxygenBlock(blocks[blocks.length - 1]);
    }
    const endLineIdx = sf.getLineAndCharacterOfPosition(node.getEnd()).line;
    const lineText = lines[endLineIdx] ?? "";
    const inlineMatch = lineText.match(/\/\/\/<\s*(.+)$/);
    if (inlineMatch) {
        return {
            file: "",
            brief: inlineMatch[1].trim(),
            details: "",
            params: [],
            returns: "",
        };
    }
    return {
        file: "",
        brief: "",
        details: "",
        params: [],
        returns: "",
    };
}

/**
 * @brief ASTノードがexport修飾子を持つか判定する。
 * @param {ts.Node} node 対象ノード。
 * @return {boolean} export修飾子があればtrue。
 */
function isExported(node) {
    const mods = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
    return Boolean(mods && mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
}

/**
 * @brief ASTノードの修飾子文字列（export/abstract/static/async/readonly/private/protected等）を収集する。
 * @param {ts.Node} node 対象ノード。
 * @return {string[]} 修飾子文字列配列。
 */
function getModifierLabels(node) {
    const mods = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
    if (!mods) {
        return [];
    }
    const map = new Map([
        [ts.SyntaxKind.ExportKeyword, "export"],
        [ts.SyntaxKind.AbstractKeyword, "abstract"],
        [ts.SyntaxKind.AsyncKeyword, "async"],
        [ts.SyntaxKind.StaticKeyword, "static"],
        [ts.SyntaxKind.ReadonlyKeyword, "readonly"],
        [ts.SyntaxKind.PrivateKeyword, "private"],
        [ts.SyntaxKind.ProtectedKeyword, "protected"],
        [ts.SyntaxKind.OverrideKeyword, "override"],
    ]);
    return mods.map((m) => map.get(m.kind)).filter(Boolean);
}

/**
 * @brief 関数・メソッドのシグネチャ文字列を簡潔に整形する。
 * @param {ts.SourceFile} sf ソースファイルAST。
 * @param {string} name 関数・メソッド名。
 * @param {ts.NodeArray<ts.ParameterDeclaration>} parameters 引数ノード一覧。
 * @param {ts.TypeNode | undefined} returnType 戻り値型ノード。
 * @param {ts.NodeArray<ts.TypeParameterDeclaration> | undefined} typeParameters 型引数ノード一覧。
 * @return {string} 整形済みシグネチャ。
 */
function formatSignature(sf, name, parameters, returnType, typeParameters) {
    const tparams = typeParameters && typeParameters.length > 0
        ? `<${typeParameters.map((tp) => tp.getText(sf).replace(/\s+/g, " ")).join(", ")}>`
        : "";
    const params = (parameters ?? []).map((p) => {
        const pname = p.name.getText(sf).replace(/\s+/g, " ");
        const opt = p.questionToken ? "?" : "";
        const dots = p.dotDotDotToken ? "..." : "";
        const ptype = p.type ? `: ${p.type.getText(sf).replace(/\s+/g, " ").slice(0, 80)}` : "";
        return `${dots}${pname}${opt}${ptype}`;
    }).join(", ");
    const ret = returnType ? `: ${returnType.getText(sf).replace(/\s+/g, " ").slice(0, 80)}` : "";
    return `${name}${tparams}(${params})${ret}`;
}

/**
 * @brief TypeScriptまたはESMファイルを解析してドキュメントモデルへ変換する。
 * @param {string} absPath ファイルの絶対パス。
 * @param {"ts" | "mjs"} lang 言語種別。
 * @return {object} ファイルドキュメントオブジェクト。
 */
function parseTsOrMjsFile(absPath, lang) {
    const relPath = path.relative(ROOT_DIR, absPath).split(path.sep).join("/");
    const text = fs.readFileSync(absPath, "utf8");
    const lines = text.split(/\r?\n/);
    const sf = ts.createSourceFile(
        relPath,
        text,
        ts.ScriptTarget.Latest,
        true,
        lang === "mjs" ? ts.ScriptKind.JS : ts.ScriptKind.TS
    );

    let fileDoc = { file: relPath, brief: "", details: "", params: [], returns: "" };
    const topMatch = text.match(/^(?:#![^\n]*\n)?\s*(\/\*\*[\s\S]*?\*\/)/);
    if (topMatch && /@file\b/.test(topMatch[1])) {
        fileDoc = parseDoxygenBlock(topMatch[1]);
    }

    const imports = [];
    const classes = [];
    const interfaces = [];
    const enums = [];
    const types = [];
    const functions = [];
    const variables = [];

    sf.forEachChild((node) => {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            imports.push({
                specifier: node.moduleSpecifier.text,
                isTypeOnly: Boolean(node.importClause?.isTypeOnly),
            });
            return;
        }

        if (ts.isClassDeclaration(node) && node.name) {
            const doc = extractNodeDoc(sf, text, lines, node);
            let extendsName = "";
            const implementsNames = [];
            for (const clause of node.heritageClauses ?? []) {
                if (clause.token === ts.SyntaxKind.ExtendsKeyword && clause.types[0]) {
                    extendsName = clause.types[0].expression.getText(sf);
                }
                else if (clause.token === ts.SyntaxKind.ImplementsKeyword) {
                    for (const t of clause.types) {
                        implementsNames.push(t.expression.getText(sf));
                    }
                }
            }
            const properties = [];
            const methods = [];
            for (const mem of node.members) {
                const mLine = sf.getLineAndCharacterOfPosition(mem.getStart(sf)).line + 1;
                const mDoc = extractNodeDoc(sf, text, lines, mem);
                const mMods = getModifierLabels(mem);
                if (ts.isPropertyDeclaration(mem)) {
                    const mName = mem.name.getText(sf);
                    const mType = mem.type ? mem.type.getText(sf).replace(/\s+/g, " ").slice(0, 100) : "";
                    properties.push({
                        name: mName,
                        type: mType,
                        modifiers: mMods,
                        line: mLine,
                        doc: mDoc,
                    });
                }
                else if (ts.isConstructorDeclaration(mem)) {
                    methods.push({
                        name: "constructor",
                        kind: "constructor",
                        signature: formatSignature(sf, "constructor", mem.parameters, undefined, undefined),
                        modifiers: mMods,
                        line: mLine,
                        doc: mDoc,
                    });
                }
                else if (ts.isMethodDeclaration(mem) || ts.isGetAccessorDeclaration(mem) || ts.isSetAccessorDeclaration(mem)) {
                    const mName = mem.name.getText(sf);
                    const kind = ts.isGetAccessorDeclaration(mem)
                        ? "getter"
                        : ts.isSetAccessorDeclaration(mem)
                            ? "setter"
                            : "method";
                    methods.push({
                        name: mName,
                        kind,
                        signature: formatSignature(sf, mName, mem.parameters, mem.type, mem.typeParameters),
                        modifiers: mMods,
                        line: mLine,
                        doc: mDoc,
                    });
                }
            }
            classes.push({
                name: node.name.text,
                file: relPath,
                lang,
                line,
                exported: isExported(node),
                modifiers: getModifierLabels(node),
                extends: extendsName,
                implements: implementsNames,
                doc,
                properties,
                methods,
            });
            return;
        }

        if (ts.isInterfaceDeclaration(node)) {
            const doc = extractNodeDoc(sf, text, lines, node);
            const members = [];
            for (const mem of node.members) {
                const mLine = sf.getLineAndCharacterOfPosition(mem.getStart(sf)).line + 1;
                const mDoc = extractNodeDoc(sf, text, lines, mem);
                if (ts.isPropertySignature(mem)) {
                    members.push({
                        name: mem.name.getText(sf),
                        type: mem.type ? mem.type.getText(sf).replace(/\s+/g, " ").slice(0, 120) : "",
                        optional: Boolean(mem.questionToken),
                        line: mLine,
                        doc: mDoc,
                    });
                }
                else if (ts.isMethodSignature(mem)) {
                    members.push({
                        name: mem.name.getText(sf),
                        type: formatSignature(sf, mem.name.getText(sf), mem.parameters, mem.type, mem.typeParameters),
                        optional: Boolean(mem.questionToken),
                        line: mLine,
                        doc: mDoc,
                    });
                }
            }
            interfaces.push({
                name: node.name.text,
                file: relPath,
                line,
                exported: isExported(node),
                doc,
                members,
            });
            return;
        }

        if (ts.isEnumDeclaration(node)) {
            const doc = extractNodeDoc(sf, text, lines, node);
            const members = node.members.map((m) => ({
                name: m.name.getText(sf),
                value: m.initializer ? m.initializer.getText(sf) : "",
                line: sf.getLineAndCharacterOfPosition(m.getStart(sf)).line + 1,
                doc: extractNodeDoc(sf, text, lines, m),
            }));
            enums.push({
                name: node.name.text,
                file: relPath,
                line,
                exported: isExported(node),
                doc,
                members,
            });
            return;
        }

        if (ts.isTypeAliasDeclaration(node)) {
            const doc = extractNodeDoc(sf, text, lines, node);
            types.push({
                name: node.name.text,
                file: relPath,
                line,
                exported: isExported(node),
                definition: node.type.getText(sf).replace(/\s+/g, " ").slice(0, 180),
                doc,
            });
            return;
        }

        if (ts.isFunctionDeclaration(node) && node.name) {
            const doc = extractNodeDoc(sf, text, lines, node);
            functions.push({
                name: node.name.text,
                file: relPath,
                lang,
                line,
                exported: isExported(node),
                modifiers: getModifierLabels(node),
                signature: formatSignature(sf, node.name.text, node.parameters, node.type, node.typeParameters),
                doc,
            });
            return;
        }

        if (ts.isVariableStatement(node)) {
            const doc = extractNodeDoc(sf, text, lines, node);
            const exp = isExported(node);
            for (const decl of node.declarationList.declarations) {
                const name = decl.name.getText(sf);
                if (name.startsWith("{") || name.startsWith("[")) {
                    continue;
                }
                const typeText = decl.type ? decl.type.getText(sf).replace(/\s+/g, " ").slice(0, 120) : "";
                variables.push({
                    name,
                    file: relPath,
                    line,
                    exported: exp,
                    type: typeText,
                    doc,
                });
            }
        }
    });

    return {
        path: relPath,
        lang,
        lineCount: lines.length,
        brief: fileDoc.brief,
        details: fileDoc.details,
        imports,
        classes,
        interfaces,
        enums,
        types,
        functions,
        variables,
    };
}

/**
 * @brief Pythonのastモジュールを用いてsrc/py配下の全Pythonファイルを解析する。
 * @return {object[]} Pythonファイルドキュメントオブジェクトの配列。
 */
function parsePythonFiles() {
    const pyScript = `
import ast, json, pathlib

root = pathlib.Path(".").resolve()
out = []

def split_doc(doc):
    if not doc:
        return "", ""
    lines = [l.rstrip() for l in doc.strip().splitlines()]
    brief = lines[0].strip() if lines else ""
    details = "\\n".join(lines[1:]).strip() if len(lines) > 1 else ""
    return brief, details

def fmt_args(args):
    parts = []
    for a in args.posonlyargs:
        ann = f": {ast.unparse(a.annotation)}" if a.annotation else ""
        parts.append(f"{a.arg}{ann}")
    for a in args.args:
        ann = f": {ast.unparse(a.annotation)}" if a.annotation else ""
        parts.append(f"{a.arg}{ann}")
    if args.vararg:
        parts.append(f"*{args.vararg.arg}")
    elif args.kwonlyargs:
        parts.append("*")
    for a in args.kwonlyargs:
        ann = f": {ast.unparse(a.annotation)}" if a.annotation else ""
        parts.append(f"{a.arg}{ann}")
    if args.kwarg:
        parts.append(f"**{args.kwarg.arg}")
    return ", ".join(parts)

def fmt_func(node):
    ret = f" -> {ast.unparse(node.returns)}" if node.returns else ""
    prefix = "async def " if isinstance(node, ast.AsyncFunctionDef) else "def "
    return f"{prefix}{node.name}({fmt_args(node.args)}){ret}"

for p in sorted((root / "src/py").rglob("*.py")):
    if p.name == "__init__.py":
        continue
    rel = p.relative_to(root).as_posix()
    src = p.read_text(encoding="utf-8")
    tree = ast.parse(src)
    brief, details = split_doc(ast.get_docstring(tree))
    imports = []
    classes = []
    functions = []
    variables = []
    for node in tree.body:
        if isinstance(node, ast.Import):
            for al in node.names:
                imports.append({"specifier": al.name, "isTypeOnly": False})
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            imports.append({"specifier": mod, "isTypeOnly": False})
        elif isinstance(node, ast.ClassDef):
            cb, cd = split_doc(ast.get_docstring(node))
            bases = [ast.unparse(b) for b in node.bases]
            props = []
            methods = []
            for item in node.body:
                if isinstance(item, ast.AnnAssign) and isinstance(item.target, ast.Name):
                    props.append({
                        "name": item.target.id,
                        "type": ast.unparse(item.annotation) if item.annotation else "",
                        "modifiers": [],
                        "line": item.lineno,
                        "doc": {"file": "", "brief": "", "details": "", "params": [], "returns": ""},
                    })
                elif isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    mb, md = split_doc(ast.get_docstring(item))
                    decs = [ast.unparse(d) for d in item.decorator_list]
                    kind = "constructor" if item.name == "__init__" else ("property" if "property" in decs else "method")
                    methods.append({
                        "name": item.name,
                        "kind": kind,
                        "signature": fmt_func(item),
                        "modifiers": decs,
                        "line": item.lineno,
                        "doc": {"file": "", "brief": mb, "details": md, "params": [], "returns": ""},
                    })
            classes.append({
                "name": node.name,
                "file": rel,
                "lang": "py",
                "line": node.lineno,
                "exported": not node.name.startswith("_"),
                "modifiers": [ast.unparse(d) for d in node.decorator_list],
                "extends": bases[0] if bases else "",
                "implements": bases[1:] if len(bases) > 1 else [],
                "doc": {"file": "", "brief": cb, "details": cd, "params": [], "returns": ""},
                "properties": props,
                "methods": methods,
            })
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            fb, fd = split_doc(ast.get_docstring(node))
            functions.append({
                "name": node.name,
                "file": rel,
                "lang": "py",
                "line": node.lineno,
                "exported": not node.name.startswith("_"),
                "modifiers": [ast.unparse(d) for d in node.decorator_list],
                "signature": fmt_func(node),
                "doc": {"file": "", "brief": fb, "details": fd, "params": [], "returns": ""},
            })
        elif isinstance(node, ast.Assign):
            for t in node.targets:
                if isinstance(t, ast.Name) and t.id.isupper():
                    variables.append({
                        "name": t.id,
                        "file": rel,
                        "line": node.lineno,
                        "exported": True,
                        "type": "",
                        "doc": {"file": "", "brief": "", "details": "", "params": [], "returns": ""},
                    })
    out.append({
        "path": rel,
        "lang": "py",
        "lineCount": len(src.splitlines()),
        "brief": brief,
        "details": details,
        "imports": imports,
        "classes": classes,
        "interfaces": [],
        "enums": [],
        "types": [],
        "functions": functions,
        "variables": variables,
    })

print(json.dumps(out, ensure_ascii=False))
`;
    const stdout = execFileSync("python3", ["-c", pyScript], {
        cwd: ROOT_DIR,
        encoding: "utf8",
        maxBuffer: 20 * 1024 * 1024,
    });
    return JSON.parse(stdout);
}

/**
 * @brief Doxygen風の静的HTMLドキュメント本体テンプレートを構築する。
 * @return {string} 完全なHTML文書文字列。
 */
function buildHtmlTemplate() {
    return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>sakuzu API Documentation</title>
<style>
:root {
    --bg: #ffffff;
    --bg-sub: #f6f8fb;
    --bg-code: #f3f6fa;
    --border: #d4dce8;
    --accent: #3d578c;
    --accent-light: #e8eef7;
    --accent-dark: #25385c;
    --text: #1e293b;
    --text-muted: #52627a;
    --badge-ts: #2563eb;
    --badge-mjs: #d97706;
    --badge-py: #059669;
    --badge-cls: #6d28d9;
    --badge-if: #0891b2;
}
* { box-sizing: border-box; }
body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", sans-serif;
    color: var(--text);
    background: var(--bg);
    display: flex;
    flex-direction: column;
    height: 100vh;
}
header {
    background: linear-gradient(180deg, #4b69a3 0%, var(--accent) 100%);
    color: #fff;
    padding: 10px 18px;
    display: flex;
    align-items: center;
    gap: 18px;
    flex-wrap: wrap;
    border-bottom: 2px solid var(--accent-dark);
}
header .brand {
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 0.02em;
    cursor: pointer;
}
header .brand small {
    font-weight: 400;
    font-size: 12px;
    opacity: 0.85;
    margin-left: 8px;
}
nav.tabs {
    display: flex;
    gap: 6px;
}
nav.tabs button {
    background: rgba(255, 255, 255, 0.14);
    color: #fff;
    border: 1px solid rgba(255, 255, 255, 0.28);
    border-radius: 4px;
    padding: 5px 12px;
    font-size: 13px;
    cursor: pointer;
}
nav.tabs button:hover { background: rgba(255, 255, 255, 0.25); }
nav.tabs button.active {
    background: #fff;
    color: var(--accent-dark);
    font-weight: 600;
}
.search-wrap {
    margin-left: auto;
    position: relative;
}
.search-wrap input {
    width: 280px;
    padding: 6px 10px;
    border-radius: 4px;
    border: 1px solid rgba(255, 255, 255, 0.4);
    font-size: 13px;
    outline: none;
}
.workspace {
    display: flex;
    flex: 1;
    min-height: 0;
}
aside.sidebar {
    width: 300px;
    min-width: 240px;
    max-width: 420px;
    background: var(--bg-sub);
    border-right: 1px solid var(--border);
    overflow-y: auto;
    padding: 12px 10px;
    font-size: 13px;
}
main.content {
    flex: 1;
    overflow-y: auto;
    padding: 20px 28px 48px;
    min-width: 0;
}
.tree-group { margin-bottom: 8px; }
.tree-dir {
    font-weight: 600;
    color: var(--accent-dark);
    padding: 4px 6px;
    cursor: pointer;
    user-select: none;
    display: flex;
    align-items: center;
    gap: 5px;
    border-radius: 4px;
}
.tree-dir:hover { background: var(--accent-light); }
.tree-children {
    margin-left: 14px;
    border-left: 1px solid #d9e2ef;
    padding-left: 6px;
}
.tree-children.collapsed { display: none; }
.tree-file {
    padding: 3px 6px;
    border-radius: 4px;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.tree-file:hover { background: var(--accent-light); }
.tree-file.active {
    background: var(--accent);
    color: #fff;
    font-weight: 600;
}
.badge {
    display: inline-block;
    font-size: 10px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 3px;
    color: #fff;
    text-transform: uppercase;
    flex-shrink: 0;
}
.badge-ts { background: var(--badge-ts); }
.badge-mjs { background: var(--badge-mjs); }
.badge-py { background: var(--badge-py); }
.badge-class { background: var(--badge-cls); }
.badge-interface { background: var(--badge-if); }
.badge-enum { background: #0f766e; }
.badge-type { background: #475569; }
.badge-func { background: #2563eb; }
.badge-mod {
    background: var(--accent-light);
    color: var(--accent-dark);
    border: 1px solid var(--border);
    font-weight: 600;
    text-transform: none;
}
h1 {
    margin: 0 0 8px;
    font-size: 22px;
    color: var(--accent-dark);
    border-bottom: 2px solid var(--accent-light);
    padding-bottom: 6px;
}
h2 {
    margin: 22px 0 10px;
    font-size: 16px;
    color: var(--accent);
    border-bottom: 1px solid var(--border);
    padding-bottom: 4px;
}
h3 { margin: 14px 0 6px; font-size: 14px; color: var(--accent-dark); }
.lead {
    font-size: 14px;
    color: var(--text);
    background: var(--bg-sub);
    border-left: 4px solid var(--accent);
    padding: 10px 14px;
    border-radius: 0 4px 4px 0;
    margin: 10px 0 16px;
    white-space: pre-wrap;
}
.stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 12px;
    margin: 16px 0 24px;
}
.stat-card {
    background: var(--bg-sub);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 12px 14px;
}
.stat-card .num { font-size: 24px; font-weight: 700; color: var(--accent); }
.stat-card .lbl { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
table.dox {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
    margin-bottom: 16px;
}
table.dox th, table.dox td {
    border: 1px solid var(--border);
    padding: 6px 10px;
    text-align: left;
    vertical-align: top;
}
table.dox th {
    background: var(--accent-light);
    color: var(--accent-dark);
    font-weight: 600;
}
table.dox tr:nth-child(even) td { background: #fafcff; }
a.sym-link {
    color: var(--accent);
    text-decoration: none;
    font-weight: 600;
    cursor: pointer;
}
a.sym-link:hover { text-decoration: underline; }
code, pre {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.member-card {
    border: 1px solid var(--border);
    border-radius: 6px;
    margin-bottom: 12px;
    overflow: hidden;
}
.member-head {
    background: var(--accent-light);
    padding: 7px 12px;
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    border-bottom: 1px solid var(--border);
}
.member-sig {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px;
    color: var(--accent-dark);
    word-break: break-word;
}
.member-line {
    margin-left: auto;
    font-size: 11px;
    color: var(--text-muted);
}
.member-body {
    padding: 10px 14px;
    font-size: 13px;
    background: #fff;
}
.member-body p { margin: 0 0 8px; }
.param-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
    margin-top: 6px;
}
.param-table td {
    padding: 3px 8px;
    border-top: 1px solid #edf2f7;
    vertical-align: top;
}
.param-name {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-weight: 600;
    color: var(--accent-dark);
    white-space: nowrap;
    width: 160px;
}
.ret-box {
    margin-top: 6px;
    padding: 5px 8px;
    background: var(--bg-code);
    border-left: 3px solid var(--accent);
    font-size: 12px;
}
.hier-tree ul {
    list-style: none;
    margin: 4px 0 4px 20px;
    padding-left: 12px;
    border-left: 2px solid #cbd5e1;
}
.hier-tree > ul { margin-left: 0; border-left: none; padding-left: 0; }
.hier-node {
    padding: 4px 8px;
    margin: 3px 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    background: var(--bg-sub);
    border: 1px solid var(--border);
    border-radius: 4px;
    font-size: 13px;
}
.hier-node.current {
    background: var(--accent-light);
    border-color: var(--accent);
    font-weight: 700;
}
.chip {
    display: inline-block;
    background: var(--bg-code);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 2px 8px;
    font-size: 11px;
    margin: 2px 4px 2px 0;
    color: var(--text-muted);
}
.muted { color: var(--text-muted); font-size: 12px; }
</style>
</head>
<body>
<header>
    <div class="brand" id="brandBtn">sakuzu <small>Doxygen-style API Documentation</small></div>
    <nav class="tabs" id="navTabs">
        <button data-tab="overview" class="active">概要</button>
        <button data-tab="files">ファイル一覧</button>
        <button data-tab="hierarchy">クラス階層</button>
        <button data-tab="classes">クラス一覧</button>
        <button data-tab="symbols">関数・型一覧</button>
    </nav>
    <div class="search-wrap">
        <input id="searchInput" type="search" placeholder="検索 (ファイル・クラス・関数・説明)..." autocomplete="off">
    </div>
</header>
<div class="workspace">
    <aside class="sidebar" id="sidebar"></aside>
    <main class="content" id="content"></main>
</div>
<script src="docs_data.js"></script>
<script>
(function () {
    const DATA = window.SAKUZU_DOCS;
    const filesByPath = new Map(DATA.files.map((f) => [f.path, f]));
    const allClasses = [];
    const classesByName = new Map();
    const childrenByParent = new Map();

    for (const f of DATA.files) {
        for (const c of f.classes) {
            allClasses.push(c);
            if (!classesByName.has(c.name)) {
                classesByName.set(c.name, c);
            }
            if (c.extends) {
                if (!childrenByParent.has(c.extends)) {
                    childrenByParent.set(c.extends, []);
                }
                childrenByParent.get(c.extends).push(c);
            }
        }
    }

    function esc(s) {
        return String(s ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function badgeLang(lang) {
        return '<span class="badge badge-' + esc(lang) + '">' + esc(lang) + '</span>';
    }

    function buildSidebar(activePath) {
        const root = {};
        for (const f of DATA.files) {
            const parts = f.path.split("/");
            let cur = root;
            for (let i = 0; i < parts.length - 1; i++) {
                if (!cur[parts[i]]) {
                    cur[parts[i]] = {};
                }
                cur = cur[parts[i]];
            }
            if (!cur.__files) {
                cur.__files = [];
            }
            cur.__files.push(f);
        }

        function renderNode(obj, prefix) {
            let html = "";
            const dirs = Object.keys(obj).filter((k) => k !== "__files").sort();
            for (const d of dirs) {
                const fullDir = prefix ? prefix + "/" + d : d;
                html += '<div class="tree-group">';
                html += '<div class="tree-dir" data-dir="' + esc(fullDir) + '">▾ ' + esc(d) + '/</div>';
                html += '<div class="tree-children">' + renderNode(obj[d], fullDir) + '</div>';
                html += '</div>';
            }
            for (const f of obj.__files ?? []) {
                const name = f.path.split("/").pop();
                const cls = f.path === activePath ? "tree-file active" : "tree-file";
                html += '<div class="' + cls + '" data-file="' + esc(f.path) + '" title="' + esc(f.path) + '">'
                    + badgeLang(f.lang) + '<span>' + esc(name) + '</span></div>';
            }
            return html;
        }

        const sb = document.getElementById("sidebar");
        sb.innerHTML = renderNode(root, "");
        sb.querySelectorAll(".tree-dir").forEach((el) => {
            el.addEventListener("click", () => {
                el.nextElementSibling.classList.toggle("collapsed");
            });
        });
        sb.querySelectorAll(".tree-file").forEach((el) => {
            el.addEventListener("click", () => {
                openFile(el.dataset.file);
            });
        });
    }

    function setActiveTab(tabName) {
        document.querySelectorAll("#navTabs button").forEach((b) => {
            b.classList.toggle("active", b.dataset.tab === tabName);
        });
    }

    function renderDocBlock(doc) {
        let html = "";
        if (doc.brief) {
            html += "<p>" + esc(doc.brief) + "</p>";
        }
        if (doc.details) {
            html += '<p class="muted" style="white-space:pre-wrap;">' + esc(doc.details) + "</p>";
        }
        if (doc.params && doc.params.length > 0) {
            html += '<table class="param-table"><tbody>';
            for (const p of doc.params) {
                html += '<tr><td class="param-name">' + esc(p.name) + '</td><td>' + esc(p.desc) + '</td></tr>';
            }
            html += "</tbody></table>";
        }
        if (doc.returns) {
            html += '<div class="ret-box"><strong>戻り値:</strong> ' + esc(doc.returns) + "</div>";
        }
        return html;
    }

    function renderOverview() {
        setActiveTab("overview");
        buildSidebar("");
        const tsFiles = DATA.files.filter((f) => f.lang === "ts").length;
        const mjsFiles = DATA.files.filter((f) => f.lang === "mjs").length;
        const pyFiles = DATA.files.filter((f) => f.lang === "py").length;
        const fnCount = DATA.files.reduce((a, f) => a + f.functions.length, 0);
        const ifCount = DATA.files.reduce((a, f) => a + f.interfaces.length + f.types.length + f.enums.length, 0);

        const groups = [
            { dir: "src/ts/base", desc: "汎用ユーティリティ・2次元ベクトル・読み上げ・音声・国際化基盤" },
            { dir: "src/ts/core", desc: "Env・MathEntity基底・表示設定・列挙型・幾何数学・行列・起動接続" },
            { dir: "src/ts/entities", desc: "図形モデル（Shape/Point/Line/Circle/Polygon/Intersections）・寸法記号・制約・Statement・場合分け木" },
            { dir: "src/ts/relations", desc: "同値類ストア・幾何関係レジストリ・Undo/Redo履歴" },
            { dir: "src/ts/deduction", desc: "疑似数式カード・描画・代数消去・関係導出" },
            { dir: "src/ts/theorem", desc: "述語レジストリ・定理照合・仮定検証/主張適用・目標抽出・不変性質発見・証明剪定" },
            { dir: "src/ts/interaction", desc: "作図ツール（Tool/Builder/SelectionTool）・操作記録・再生・理由・選択ダイアログ" },
            { dir: "src/ts/ui", desc: "Canvas描画（View）・格子表示（CanvasGrid）・DOM管理・図形履歴" },
            { dir: "src/ts/ai", desc: "512x512 AI統合ワークスペース・ツール仕様・ベクターアイコン・ターゲットマップ・証明セッション" },
            { dir: "src/ts/app", desc: "Webアプリ本体・図面ブラウザ・再生UI・ローカルファイル連携" },
            { dir: "src/mjs", desc: "Node.jsヘッドレス実行・Skia RPCワーカー・教師問題生成ワーカー・DAG検証・循環依存検査・ドキュメント生成" },
            { dir: "src/py/env", desc: "SakuzuEnv統一アダプタ・定理DAG・データセット共通ユーティリティ・3ヘッド統合モデル" },
            { dir: "src/py/data", desc: "学習データ生成・Backplay 1クリックトレース生成・相似変換データ拡張" },
            { dir: "src/py/train", desc: "AlphaZero統合学習・MCTS評価・証明剪定蒸留・PLR×EXP3自己学習・PAIRED教師RL" },
        ];

        let html = "<h1>sakuzu ソースコード API ドキュメント</h1>";
        html += '<div class="lead">生成日時: ' + esc(DATA.generatedAt) + ' / 対象: src/ 配下の TypeScript・Node ESM・Python モジュール</div>';
        html += '<div class="stats-grid">'
            + '<div class="stat-card"><div class="num">' + DATA.files.length + '</div><div class="lbl">総ソースファイル数</div></div>'
            + '<div class="stat-card"><div class="num">' + tsFiles + '</div><div class="lbl">TypeScript (src/ts)</div></div>'
            + '<div class="stat-card"><div class="num">' + mjsFiles + '</div><div class="lbl">Node ESM (src/mjs)</div></div>'
            + '<div class="stat-card"><div class="num">' + pyFiles + '</div><div class="lbl">Python (src/py)</div></div>'
            + '<div class="stat-card"><div class="num">' + allClasses.length + '</div><div class="lbl">クラス数</div></div>'
            + '<div class="stat-card"><div class="num">' + fnCount + '</div><div class="lbl">トップレベル関数数</div></div>'
            + '<div class="stat-card"><div class="num">' + ifCount + '</div><div class="lbl">型・Interface・Enum</div></div>'
            + '</div>';

        html += "<h2>モジュール構成</h2>";
        html += '<table class="dox"><thead><tr><th>フォルダ</th><th>ファイル数</th><th>役割</th></tr></thead><tbody>';
        for (const g of groups) {
            const cnt = DATA.files.filter((f) => f.path.startsWith(g.dir + "/")).length;
            html += '<tr><td><code>' + esc(g.dir) + '/</code></td><td>' + cnt + '</td><td>' + esc(g.desc) + '</td></tr>';
        }
        html += "</tbody></table>";
        document.getElementById("content").innerHTML = html;
    }

    function renderFileList() {
        setActiveTab("files");
        buildSidebar("");
        let html = "<h1>ファイル一覧 (" + DATA.files.length + ")</h1>";
        html += '<table class="dox"><thead><tr><th>言語</th><th>ファイル</th><th>行数</th><th>クラス</th><th>関数</th><th>概要</th></tr></thead><tbody>';
        for (const f of DATA.files) {
            html += '<tr>'
                + '<td>' + badgeLang(f.lang) + '</td>'
                + '<td><a class="sym-link" data-open-file="' + esc(f.path) + '">' + esc(f.path) + '</a></td>'
                + '<td>' + f.lineCount + '</td>'
                + '<td>' + f.classes.length + '</td>'
                + '<td>' + f.functions.length + '</td>'
                + '<td>' + esc(f.brief) + '</td>'
                + '</tr>';
        }
        html += "</tbody></table>";
        const content = document.getElementById("content");
        content.innerHTML = html;
        bindLinks(content);
    }

    function renderHierarchySubtree(cls, currentName, visited) {
        if (visited.has(cls.name)) {
            return "";
        }
        visited.add(cls.name);
        const kids = (childrenByParent.get(cls.name) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name));
        const curCls = cls.name === currentName ? "hier-node current" : "hier-node";
        let html = '<li><div class="' + curCls + '">' + badgeLang(cls.lang)
            + '<a class="sym-link" data-open-class="' + esc(cls.name) + '">' + esc(cls.name) + '</a>'
            + '<span class="muted">' + esc(cls.doc.brief) + '</span></div>';
        if (kids.length > 0) {
            html += "<ul>";
            for (const k of kids) {
                html += renderHierarchySubtree(k, currentName, visited);
            }
            html += "</ul>";
        }
        html += "</li>";
        return html;
    }

    function renderHierarchy() {
        setActiveTab("hierarchy");
        buildSidebar("");
        const roots = allClasses
            .filter((c) => !c.extends || !classesByName.has(c.extends))
            .sort((a, b) => {
                const ca = (childrenByParent.get(a.name) ?? []).length;
                const cb = (childrenByParent.get(b.name) ?? []).length;
                if (ca !== cb) {
                    return cb - ca;
                }
                return a.name.localeCompare(b.name);
            });
        let html = "<h1>クラス継承階層 (" + allClasses.length + " クラス)</h1>";
        html += '<div class="hier-tree"><ul>';
        const visited = new Set();
        for (const r of roots) {
            html += renderHierarchySubtree(r, "", visited);
        }
        html += "</ul></div>";
        const content = document.getElementById("content");
        content.innerHTML = html;
        bindLinks(content);
    }

    function renderClassList() {
        setActiveTab("classes");
        buildSidebar("");
        const sorted = allClasses.slice().sort((a, b) => a.name.localeCompare(b.name));
        let html = "<h1>クラス一覧 (" + sorted.length + ")</h1>";
        html += '<table class="dox"><thead><tr><th>クラス名</th><th>基底クラス</th><th>定義ファイル</th><th>概要</th></tr></thead><tbody>';
        for (const c of sorted) {
            html += '<tr>'
                + '<td>' + badgeLang(c.lang) + ' <a class="sym-link" data-open-class="' + esc(c.name) + '">' + esc(c.name) + '</a></td>'
                + '<td>' + (c.extends ? (classesByName.has(c.extends) ? '<a class="sym-link" data-open-class="' + esc(c.extends) + '">' + esc(c.extends) + '</a>' : '<code>' + esc(c.extends) + '</code>') : '<span class="muted">-</span>') + '</td>'
                + '<td><a class="sym-link" data-open-file="' + esc(c.file) + '">' + esc(c.file) + ':' + c.line + '</a></td>'
                + '<td>' + esc(c.doc.brief) + '</td>'
                + '</tr>';
        }
        html += "</tbody></table>";
        const content = document.getElementById("content");
        content.innerHTML = html;
        bindLinks(content);
    }

    function renderSymbols() {
        setActiveTab("symbols");
        buildSidebar("");
        const rows = [];
        for (const f of DATA.files) {
            for (const fn of f.functions) {
                rows.push({ kind: "func", name: fn.name, file: f.path, line: fn.line, lang: f.lang, brief: fn.doc.brief });
            }
            for (const it of f.interfaces) {
                rows.push({ kind: "interface", name: it.name, file: f.path, line: it.line, lang: f.lang, brief: it.doc.brief });
            }
            for (const en of f.enums) {
                rows.push({ kind: "enum", name: en.name, file: f.path, line: en.line, lang: f.lang, brief: en.doc.brief });
            }
            for (const tp of f.types) {
                rows.push({ kind: "type", name: tp.name, file: f.path, line: tp.line, lang: f.lang, brief: tp.doc.brief });
            }
        }
        rows.sort((a, b) => a.name.localeCompare(b.name));
        let html = "<h1>関数・型・Interface・Enum 一覧 (" + rows.length + ")</h1>";
        html += '<table class="dox"><thead><tr><th>種別</th><th>シンボル</th><th>定義ファイル</th><th>概要</th></tr></thead><tbody>';
        for (const r of rows) {
            html += '<tr>'
                + '<td><span class="badge badge-' + esc(r.kind) + '">' + esc(r.kind) + '</span></td>'
                + '<td><code>' + esc(r.name) + '</code></td>'
                + '<td><a class="sym-link" data-open-file="' + esc(r.file) + '">' + esc(r.file) + ':' + r.line + '</a></td>'
                + '<td>' + esc(r.brief) + '</td>'
                + '</tr>';
        }
        html += "</tbody></table>";
        const content = document.getElementById("content");
        content.innerHTML = html;
        bindLinks(content);
    }

    function openClass(name) {
        const c = classesByName.get(name);
        if (!c) {
            return;
        }
        setActiveTab("classes");
        buildSidebar(c.file);

        const ancestors = [];
        let cur = c.extends;
        const seen = new Set([c.name]);
        while (cur && !seen.has(cur)) {
            seen.add(cur);
            ancestors.unshift(cur);
            const parentObj = classesByName.get(cur);
            cur = parentObj ? parentObj.extends : "";
        }

        let html = "<h1>" + badgeLang(c.lang) + " class " + esc(c.name) + "</h1>";
        html += '<p class="muted">定義: <a class="sym-link" data-open-file="' + esc(c.file) + '">' + esc(c.file) + ':' + c.line + '</a></p>';
        if (c.doc.brief || c.doc.details) {
            html += '<div class="lead">' + esc(c.doc.brief) + (c.doc.details ? "\\n\\n" + esc(c.doc.details) : "") + '</div>';
        }

        if (ancestors.length > 0 || (childrenByParent.get(c.name) ?? []).length > 0) {
            html += "<h2>継承関係</h2>";
            if (ancestors.length > 0) {
                html += "<p>";
                for (const a of ancestors) {
                    html += (classesByName.has(a)
                        ? '<a class="sym-link" data-open-class="' + esc(a) + '">' + esc(a) + '</a>'
                        : '<code>' + esc(a) + '</code>') + " &rarr; ";
                }
                html += "<strong>" + esc(c.name) + "</strong></p>";
            }
            const kids = childrenByParent.get(c.name) ?? [];
            if (kids.length > 0) {
                html += '<div class="hier-tree"><ul>' + renderHierarchySubtree(c, c.name, new Set()) + '</ul></div>';
            }
        }

        if (c.properties.length > 0) {
            html += "<h2>メンバー変数 (" + c.properties.length + ")</h2>";
            html += '<table class="dox"><thead><tr><th>名前</th><th>型</th><th>説明</th><th>行</th></tr></thead><tbody>';
            for (const p of c.properties) {
                const mods = p.modifiers.map((m) => '<span class="badge badge-mod">' + esc(m) + '</span>').join(" ");
                html += '<tr><td>' + mods + ' <code>' + esc(p.name) + '</code></td><td><code>' + esc(p.type || "-") + '</code></td><td>' + esc(p.doc.brief) + '</td><td>L' + p.line + '</td></tr>';
            }
            html += "</tbody></table>";
        }

        if (c.methods.length > 0) {
            html += "<h2>メソッド (" + c.methods.length + ")</h2>";
            for (const m of c.methods) {
                const mods = m.modifiers.map((x) => '<span class="badge badge-mod">' + esc(x) + '</span>').join(" ");
                html += '<div class="member-card">'
                    + '<div class="member-head">' + mods + '<span class="member-sig">' + esc(m.signature) + '</span><span class="member-line">L' + m.line + '</span></div>'
                    + '<div class="member-body">' + renderDocBlock(m.doc) + '</div>'
                    + '</div>';
            }
        }

        const content = document.getElementById("content");
        content.innerHTML = html;
        content.scrollTop = 0;
        bindLinks(content);
    }

    function openFile(filePath) {
        const f = filesByPath.get(filePath);
        if (!f) {
            return;
        }
        setActiveTab("files");
        buildSidebar(f.path);

        let html = "<h1>" + badgeLang(f.lang) + " " + esc(f.path) + "</h1>";
        html += '<p class="muted">行数: ' + f.lineCount + ' / クラス: ' + f.classes.length + ' / 関数: ' + f.functions.length + '</p>';
        if (f.brief || f.details) {
            html += '<div class="lead">' + esc(f.brief) + (f.details ? "\\n\\n" + esc(f.details) : "") + '</div>';
        }

        if (f.imports.length > 0) {
            html += "<h2>依存モジュール (" + f.imports.length + ")</h2><div>";
            for (const imp of f.imports) {
                html += '<span class="chip">' + (imp.isTypeOnly ? "type " : "") + esc(imp.specifier) + '</span>';
            }
            html += "</div>";
        }

        if (f.classes.length > 0) {
            html += "<h2>クラス (" + f.classes.length + ")</h2>";
            html += '<table class="dox"><thead><tr><th>クラス</th><th>継承</th><th>メンバー数</th><th>説明</th></tr></thead><tbody>';
            for (const c of f.classes) {
                html += '<tr>'
                    + '<td><a class="sym-link" data-open-class="' + esc(c.name) + '">' + esc(c.name) + '</a></td>'
                    + '<td>' + (c.extends ? '<code>' + esc(c.extends) + '</code>' : '-') + '</td>'
                    + '<td>' + c.properties.length + ' prop / ' + c.methods.length + ' method</td>'
                    + '<td>' + esc(c.doc.brief) + '</td>'
                    + '</tr>';
            }
            html += "</tbody></table>";
        }

        if (f.interfaces.length > 0) {
            html += "<h2>Interface (" + f.interfaces.length + ")</h2>";
            for (const it of f.interfaces) {
                html += '<div class="member-card"><div class="member-head"><span class="badge badge-interface">interface</span><span class="member-sig">' + esc(it.name) + '</span><span class="member-line">L' + it.line + '</span></div>';
                html += '<div class="member-body">' + renderDocBlock(it.doc);
                if (it.members.length > 0) {
                    html += '<table class="param-table"><tbody>';
                    for (const m of it.members) {
                        html += '<tr><td class="param-name">' + esc(m.name) + (m.optional ? "?" : "") + '</td><td><code>' + esc(m.type) + '</code><br>' + esc(m.doc.brief) + '</td></tr>';
                    }
                    html += "</tbody></table>";
                }
                html += "</div></div>";
            }
        }

        if (f.enums.length > 0) {
            html += "<h2>Enum (" + f.enums.length + ")</h2>";
            for (const en of f.enums) {
                html += '<div class="member-card"><div class="member-head"><span class="badge badge-enum">enum</span><span class="member-sig">' + esc(en.name) + '</span><span class="member-line">L' + en.line + '</span></div>';
                html += '<div class="member-body">' + renderDocBlock(en.doc);
                html += '<table class="param-table"><tbody>';
                for (const m of en.members) {
                    html += '<tr><td class="param-name">' + esc(m.name) + '</td><td><code>' + esc(m.value) + '</code> ' + esc(m.doc.brief) + '</td></tr>';
                }
                html += "</tbody></table></div></div>";
            }
        }

        if (f.types.length > 0) {
            html += "<h2>型エイリアス (" + f.types.length + ")</h2>";
            for (const tp of f.types) {
                html += '<div class="member-card"><div class="member-head"><span class="badge badge-type">type</span><span class="member-sig">' + esc(tp.name) + ' = ' + esc(tp.definition) + '</span><span class="member-line">L' + tp.line + '</span></div>';
                html += '<div class="member-body">' + renderDocBlock(tp.doc) + '</div></div>';
            }
        }

        if (f.functions.length > 0) {
            html += "<h2>関数 (" + f.functions.length + ")</h2>";
            for (const fn of f.functions) {
                const mods = fn.modifiers.map((x) => '<span class="badge badge-mod">' + esc(x) + '</span>').join(" ");
                html += '<div class="member-card"><div class="member-head">' + mods + '<span class="member-sig">' + esc(fn.signature) + '</span><span class="member-line">L' + fn.line + '</span></div>';
                html += '<div class="member-body">' + renderDocBlock(fn.doc) + '</div></div>';
            }
        }

        if (f.variables.length > 0) {
            html += "<h2>定数・変数 (" + f.variables.length + ")</h2>";
            html += '<table class="dox"><thead><tr><th>名前</th><th>型</th><th>説明</th><th>行</th></tr></thead><tbody>';
            for (const v of f.variables) {
                html += '<tr><td><code>' + esc(v.name) + '</code></td><td><code>' + esc(v.type || "-") + '</code></td><td>' + esc(v.doc.brief) + '</td><td>L' + v.line + '</td></tr>';
            }
            html += "</tbody></table>";
        }

        const content = document.getElementById("content");
        content.innerHTML = html;
        content.scrollTop = 0;
        bindLinks(content);
    }

    function renderSearch(query) {
        const q = query.trim().toLowerCase();
        if (!q) {
            renderOverview();
            return;
        }
        const hits = [];
        for (const f of DATA.files) {
            if (f.path.toLowerCase().includes(q) || (f.brief || "").toLowerCase().includes(q)) {
                hits.push({ kind: "file", name: f.path, targetFile: f.path, brief: f.brief, lang: f.lang });
            }
            for (const c of f.classes) {
                if (c.name.toLowerCase().includes(q) || (c.doc.brief || "").toLowerCase().includes(q)) {
                    hits.push({ kind: "class", name: c.name, targetClass: c.name, loc: f.path + ":" + c.line, brief: c.doc.brief, lang: f.lang });
                }
                for (const m of c.methods) {
                    if (m.name.toLowerCase().includes(q) || (m.doc.brief || "").toLowerCase().includes(q)) {
                        hits.push({ kind: "func", name: c.name + "." + m.name, targetClass: c.name, loc: f.path + ":" + m.line, brief: m.doc.brief, lang: f.lang });
                    }
                }
            }
            for (const fn of f.functions) {
                if (fn.name.toLowerCase().includes(q) || (fn.doc.brief || "").toLowerCase().includes(q)) {
                    hits.push({ kind: "func", name: fn.name, targetFile: f.path, loc: f.path + ":" + fn.line, brief: fn.doc.brief, lang: f.lang });
                }
            }
            for (const it of f.interfaces) {
                if (it.name.toLowerCase().includes(q) || (it.doc.brief || "").toLowerCase().includes(q)) {
                    hits.push({ kind: "interface", name: it.name, targetFile: f.path, loc: f.path + ":" + it.line, brief: it.doc.brief, lang: f.lang });
                }
            }
        }

        let html = "<h1>検索結果: &ldquo;" + esc(query) + "&rdquo; (" + hits.length + " 件)</h1>";
        if (hits.length === 0) {
            html += '<p class="muted">一致するシンボルまたはファイルが見つかりませんでした。</p>';
        }
        else {
            html += '<table class="dox"><thead><tr><th>種別</th><th>名前</th><th>場所</th><th>概要</th></tr></thead><tbody>';
            for (const h of hits.slice(0, 200)) {
                const linkAttr = h.targetClass
                    ? 'data-open-class="' + esc(h.targetClass) + '"'
                    : 'data-open-file="' + esc(h.targetFile) + '"';
                html += '<tr>'
                    + '<td>' + badgeLang(h.lang) + '</td>'
                    + '<td><a class="sym-link" ' + linkAttr + '>' + esc(h.name) + '</a></td>'
                    + '<td><code>' + esc(h.loc || h.targetFile) + '</code></td>'
                    + '<td>' + esc(h.brief) + '</td>'
                    + '</tr>';
            }
            html += "</tbody></table>";
        }
        const content = document.getElementById("content");
        content.innerHTML = html;
        bindLinks(content);
    }

    function bindLinks(rootEl) {
        rootEl.querySelectorAll("[data-open-file]").forEach((el) => {
            el.addEventListener("click", () => openFile(el.dataset.openFile));
        });
        rootEl.querySelectorAll("[data-open-class]").forEach((el) => {
            el.addEventListener("click", () => openClass(el.dataset.openClass));
        });
    }

    document.getElementById("brandBtn").addEventListener("click", renderOverview);
    document.querySelectorAll("#navTabs button").forEach((btn) => {
        btn.addEventListener("click", () => {
            const t = btn.dataset.tab;
            if (t === "overview") { renderOverview(); }
            else if (t === "files") { renderFileList(); }
            else if (t === "hierarchy") { renderHierarchy(); }
            else if (t === "classes") { renderClassList(); }
            else if (t === "symbols") { renderSymbols(); }
        });
    });
    document.getElementById("searchInput").addEventListener("input", (ev) => {
        renderSearch(ev.target.value);
    });

    renderOverview();
})();
</script>
</body>
</html>
`;
}

/**
 * @brief src/配下の全ソースを解析してDoxygen風HTMLドキュメント一式を書き出す。
 */
function main() {
    const { outputDir } = parseArgs(process.argv.slice(2));
    const tsFiles = walkFiles(path.join(ROOT_DIR, "src/ts"), [".ts"]);
    const mjsFiles = walkFiles(path.join(ROOT_DIR, "src/mjs"), [".mjs"]);

    const files = [
        ...tsFiles.map((f) => parseTsOrMjsFile(f, "ts")),
        ...mjsFiles.map((f) => parseTsOrMjsFile(f, "mjs")),
        ...parsePythonFiles(),
    ].sort((a, b) => a.path.localeCompare(b.path));

    const payload = {
        generatedAt: new Date().toISOString(),
        files,
    };

    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(
        path.join(outputDir, "docs_data.js"),
        `window.SAKUZU_DOCS = ${JSON.stringify(payload)};\n`,
        "utf8"
    );
    fs.writeFileSync(path.join(outputDir, "index.html"), buildHtmlTemplate(), "utf8");

    const classCount = files.reduce((acc, f) => acc + f.classes.length, 0);
    const fnCount = files.reduce((acc, f) => acc + f.functions.length, 0);
    console.log(
        `Generated Doxygen-style docs -> ${path.relative(ROOT_DIR, path.join(outputDir, "index.html"))} `
        + `(files=${files.length}, classes=${classCount}, functions=${fnCount})`
    );
}

main();
