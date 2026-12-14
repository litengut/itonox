import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import {
  transformAsync,
  types as t,
  type NodePath,
  type PluginObject,
} from "@babel/core";
import { compile as compileTailwind } from "tailwindcss";

/**
 * Compiles an interactive note's `index.jsx` into a module whose default
 * export is a factory:
 *
 *   export default function (__g, __web, __guard) { …; return Component; }
 *
 * The note never imports anything. Solid, the UI kit, icons and the `itonox`
 * SDK are globals: the factory destructures the ones the code uses from `__g`,
 * which the renderer passes in. Solid's compiled JSX helpers come from
 * `__web`, the app's own Solid runtime, so there is one Solid in the window.
 * Every loop calls `__guard()`, which throws when a loop runs too long
 * instead of freezing the app.
 */

export type CompileRequest = {
  source: string;
  /**
   * "module" (default): `index.jsx` with a default export.
   * "block": a `solid` block in a Markdown note. Without a default export,
   * its statements become the body of a component that returns the last
   * expression, so `<ProgressBar value={3} />` alone is a block.
   */
  mode?: "module" | "block";
  /** Names the renderer provides in `__g`. */
  globals: string[];
  /** The app's Tailwind theme (`packages/itonox-ui/src/theme.css`). */
  theme: string;
};

export type CompileResult =
  | { code: string; css: string }
  | { error: string; line?: number; column?: number };

/** Resolves from this package (or, once bundled, from the app that bundles it), where Babel 8 lives. */
const require = createRequire(import.meta.url);

/** Module name the Solid compiler imports its DOM helpers from. */
const webModule = "itonox:web";

/** A code-frame error that also carries its line and column. */
function frameError(path: NodePath, message: string) {
  const error = path.buildCodeFrameError(message) as Error & {
    loc?: { line: number; column: number };
  };
  const start = path.node.loc?.start;
  if (start) error.loc = { line: start.line, column: start.column };
  return error;
}

/**
 * Block mode: wraps a block without a default export into
 * `export default function Block(props) { …statements; return <last expression>; }`.
 * Works on the AST, so error positions stay those of the block's own lines.
 */
function wrapBlock(): PluginObject {
  return {
    name: "itonox-wrap-block",
    visitor: {
      Program(path) {
        const body = path.node.body;
        if (body.some((node) => t.isExportDefaultDeclaration(node))) return;
        const statements = [...body];
        const last = statements[statements.length - 1];
        if (last && t.isExpressionStatement(last)) {
          statements[statements.length - 1] = t.returnStatement(
            last.expression,
          );
        } else if (!last || !t.isReturnStatement(last)) {
          statements.push(t.returnStatement(t.nullLiteral()));
        }
        // Imports stay at the top level, where checkModule reports them.
        const imports = statements.filter((node) =>
          t.isImportDeclaration(node),
        );
        const rest = statements.filter((node) => !t.isImportDeclaration(node));
        path.node.body = [
          ...imports,
          t.exportDefaultDeclaration(
            t.functionDeclaration(
              t.identifier("Block"),
              [t.identifier("props")],
              t.blockStatement(rest as t.Statement[]),
            ),
          ),
        ];
      },
    },
  };
}

/** Rejects imports and checks for a default export, on the user's source. */
function checkModule(): PluginObject {
  return {
    name: "itonox-check-module",
    visitor: {
      // On enter, before the TypeScript preset drops unused imports.
      Program(path) {
        for (const statement of path.get("body")) {
          if (statement.isImportDeclaration())
            throw frameError(
              statement,
              `Interactive notes can't import "${statement.node.source.value}". ` +
                "Solid, UI, Kit, Icons, Icon, itonox and lib are already global; use them directly.",
            );
          if (
            statement.isExportAllDeclaration() ||
            (statement.isExportNamedDeclaration() && statement.node.source)
          )
            throw frameError(
              statement,
              "Interactive notes can't re-export modules.",
            );
        }
        if (!path.node.body.some((node) => t.isExportDefaultDeclaration(node)))
          throw frameError(
            path,
            "index.jsx needs a default export: the component to render, " +
              "like `export default function View() { … }`.",
          );
      },
      ImportExpression(path) {
        throw frameError(
          path,
          "Interactive notes can't use dynamic import(). " +
            "Solid, UI, Kit, Icons, Icon, itonox and lib are already global; use them directly.",
        );
      },
    },
  };
}

/** Wraps the compiled module into the factory (see the file comment). */
function wrapFactory(globals: ReadonlySet<string>): PluginObject {
  return {
    name: "itonox-wrap-factory",
    visitor: {
      // `@solidjs/babel-plugin` compiles `draggable="true"` / `draggable={true}`
      // into the boolean shorthand `<div draggable>`, which Chromium treats as
      // non-draggable because HTML `draggable` requires the literal string "true".
      TemplateElement(path) {
        if (!path.node.value.raw.includes("draggable")) return;
        const fix = (text: string) =>
          text.replace(/\bdraggable(?=[\s>/])/g, 'draggable="true"');
        path.node.value.raw = fix(path.node.value.raw);
        if (path.node.value.cooked != null) {
          path.node.value.cooked = fix(path.node.value.cooked);
        }
      },
      Loop(path) {
        const guard = t.expressionStatement(
          t.callExpression(t.identifier("__guard"), []),
        );
        const body = path.node.body;
        if (t.isBlockStatement(body)) body.body.unshift(guard);
        else path.node.body = t.blockStatement([guard, body]);
      },
      Program: {
        exit(path) {
          path.scope.crawl();
          const used = Object.keys(
            (path.scope as unknown as { globals: Record<string, unknown> })
              .globals,
          ).filter((name) => globals.has(name));

          const web: t.ObjectProperty[] = [];
          const body: t.Statement[] = [];
          let component: t.Expression | null = null;
          for (const node of path.node.body) {
            if (t.isImportDeclaration(node)) {
              for (const specifier of node.specifiers) {
                if (!t.isImportSpecifier(specifier)) continue;
                const imported = t.isIdentifier(specifier.imported)
                  ? specifier.imported.name
                  : specifier.imported.value;
                web.push(
                  t.objectProperty(
                    t.identifier(imported),
                    t.identifier(specifier.local.name),
                  ),
                );
              }
            } else if (t.isExportDefaultDeclaration(node)) {
              const declaration = node.declaration;
              if (
                (t.isFunctionDeclaration(declaration) ||
                  t.isClassDeclaration(declaration)) &&
                declaration.id
              ) {
                body.push(declaration);
                component = t.identifier(declaration.id.name);
              } else if (t.isFunctionDeclaration(declaration)) {
                component = t.functionExpression(
                  null,
                  declaration.params,
                  declaration.body,
                  declaration.generator,
                  declaration.async,
                );
              } else if (t.isClassDeclaration(declaration)) {
                component = t.classExpression(
                  null,
                  declaration.superClass,
                  declaration.body,
                );
              } else if (t.isExpression(declaration)) {
                component = declaration;
              }
            } else if (t.isExportNamedDeclaration(node)) {
              if (node.declaration) body.push(node.declaration);
            } else {
              body.push(node);
            }
          }

          const prelude: t.Statement[] = [];
          if (web.length)
            prelude.push(
              t.variableDeclaration("const", [
                t.variableDeclarator(
                  t.objectPattern(web),
                  t.identifier("__web"),
                ),
              ]),
            );
          if (used.length)
            prelude.push(
              t.variableDeclaration("const", [
                t.variableDeclarator(
                  t.objectPattern(
                    used.map((name) =>
                      t.objectProperty(
                        t.identifier(name),
                        t.identifier(name),
                        false,
                        true,
                      ),
                    ),
                  ),
                  t.identifier("__g"),
                ),
              ]),
            );

          path.node.body = [
            t.exportDefaultDeclaration(
              t.functionDeclaration(
                t.identifier("__itonoxNode"),
                [
                  t.identifier("__g"),
                  t.identifier("__web"),
                  t.identifier("__guard"),
                ],
                t.blockStatement([
                  ...prelude,
                  ...body,
                  t.returnStatement(component ?? t.identifier("undefined")),
                ]),
              ),
            ),
          ];
        },
      },
    },
  };
}

/** Strips Babel's "/index.tsx: " prefix from error messages. */
function cleanMessage(message: string) {
  return message.replace(/^[^\n]*?index\.tsx:\s*/, "");
}

export async function compileScript(
  source: string,
  globals: Iterable<string>,
  mode: CompileRequest["mode"] = "module",
) {
  const solid = await transformAsync(source, {
    filename: "index.tsx",
    babelrc: false,
    highlightCode: false,
    configFile: false,
    sourceType: "module",
    // Blocks may `return <jsx>` at the top level; wrapBlock puts it in a function.
    parserOpts: { allowReturnOutsideFunction: mode === "block" },
    presets: [
      [
        require.resolve("@babel/preset-typescript"),
        { onlyRemoveTypeImports: false },
      ],
    ],
    plugins: [
      ...(mode === "block" ? [wrapBlock] : []),
      checkModule,
      [
        require.resolve("@solidjs/babel-plugin"),
        { moduleName: webModule, generate: "dom" },
      ],
    ],
  });
  if (!solid?.code) throw new Error("The component compiled to nothing.");
  const wrapped = await transformAsync(solid.code, {
    filename: "index.js",
    babelrc: false,
    configFile: false,
    sourceType: "module",
    plugins: [() => wrapFactory(new Set(globals))],
  });
  if (!wrapped?.code) throw new Error("The component compiled to nothing.");
  return wrapped.code;
}

async function loadStylesheet(id: string, base: string) {
  const file = id.startsWith(".")
    ? path.resolve(base, id)
    : require.resolve(id === "tailwindcss" ? "tailwindcss/index.css" : id);
  return {
    path: file,
    base: path.dirname(file),
    content: await fs.readFile(file, "utf8"),
  };
}

/** Class name candidates: every quoted or whitespace-separated token. */
export function classCandidates(source: string) {
  const candidates = new Set<string>();
  for (const token of source.split(/[\s"'`]+/)) {
    if (!token || token.length > 200) continue;
    candidates.add(token);
    const trimmed = token.replace(/^[{(,;]+|[}),;]+$/g, "");
    if (trimmed && trimmed !== token) candidates.add(trimmed);
  }
  return [...candidates];
}

/**
 * Tailwind utilities for the classes the note uses, built against the app's
 * theme so tokens like `bg-field` and `text-fg-muted` work. The app's own CSS
 * only contains classes from its source, so each note brings its own.
 */
export async function compileCss(source: string, theme: string) {
  const compiler = await compileTailwind(
    [
      "@layer theme, base, components, utilities;",
      '@import "tailwindcss/theme.css" layer(theme);',
      '@import "tailwindcss/utilities.css" layer(utilities);',
      theme,
    ].join("\n"),
    {
      base: path.dirname(require.resolve("tailwindcss/package.json")),
      loadStylesheet,
    },
  );
  return compiler.build(classCandidates(source));
}

const cache = new Map<string, CompileResult>();

export async function compileInteractive({
  source,
  globals,
  theme,
  mode = "module",
}: CompileRequest): Promise<CompileResult> {
  const key = createHash("sha256")
    .update(mode)
    .update("\0")
    .update(source)
    .update("\0")
    .update(globals.join(","))
    .update("\0")
    .update(theme)
    .digest("hex");
  const cached = cache.get(key);
  if (cached) return cached;
  let result: CompileResult;
  try {
    const [code, css] = await Promise.all([
      compileScript(source, globals, mode),
      compileCss(source, theme).catch(() => ""),
    ]);
    result = { code, css };
  } catch (cause) {
    const error = cause as Error & { loc?: { line: number; column: number } };
    result = {
      error: cleanMessage(error.message ?? String(error)),
      ...(error.loc && { line: error.loc.line, column: error.loc.column }),
    };
  }
  if (cache.size > 64) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}
