import type { ContextReader } from "@itonox/core/commands";

/** A source span in the original expression (0-based, end exclusive). */
export type SourceRange = {
  start: number;
  end: number;
};

export type ComparisonOp = "==" | "!=" | ">=" | "<=" | ">" | "<";

export type WhenNode =
  | { t: "id"; name: string; range: SourceRange }
  | { t: "lit"; value: string | number | boolean; range: SourceRange }
  | { t: "not"; x: WhenNode; range: SourceRange }
  | { t: "and" | "or"; a: WhenNode; b: WhenNode; range: SourceRange }
  | { t: "cmp"; op: ComparisonOp; a: WhenNode; b: WhenNode; range: SourceRange };

export type WhenToken = {
  value: string;
  start: number;
  end: number;
};

const tokenRe =
  /\s*(&&|\|\||==|!=|>=|<=|>|<|!|\(|\)|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|-?\d+(?:\.\d+)?|[A-Za-z_][\w.\-]*)/y;

const comparisonOps = new Set<string>(["==", "!=", ">", "<", ">=", "<="]);

export function unquoteString(raw: string): string {
  if (raw.length < 2) return raw;
  const quote = raw[0];
  if (quote === '"' && raw.endsWith('"')) {
    try {
      return String(JSON.parse(raw));
    } catch {
      return raw.slice(1, -1);
    }
  }
  if (quote === "'" && raw.endsWith("'")) {
    return raw.slice(1, -1).replace(/\\(.)/g, "$1");
  }
  return raw;
}

export function tokenizeWhen(source: string): WhenToken[] {
  const out: WhenToken[] = [];
  let pos = 0;
  while (pos < source.length) {
    if (/^\s*$/.test(source.slice(pos))) break;
    tokenRe.lastIndex = pos;
    const match = tokenRe.exec(source);
    if (!match) throw new Error(`Bad when expression: ${source}`);
    const value = match[1]!;
    const end = tokenRe.lastIndex;
    const start = end - value.length;
    out.push({ value, start, end });
    pos = end;
  }
  return out;
}

export function parseWhen(source: string): WhenNode {
  const tokens = tokenizeWhen(source);
  let i = 0;
  const peek = () => tokens[i];

  const orExpr = (): WhenNode => {
    let a = andExpr();
    while (peek()?.value === "||") {
      i++;
      const b = andExpr();
      a = { t: "or", a, b, range: { start: a.range.start, end: b.range.end } };
    }
    return a;
  };

  const andExpr = (): WhenNode => {
    let a = cmpExpr();
    while (peek()?.value === "&&") {
      i++;
      const b = cmpExpr();
      a = { t: "and", a, b, range: { start: a.range.start, end: b.range.end } };
    }
    return a;
  };

  const cmpExpr = (): WhenNode => {
    const a = unary();
    const op = peek();
    if (op && comparisonOps.has(op.value)) {
      i++;
      const b = operand();
      return {
        t: "cmp",
        op: op.value as ComparisonOp,
        a,
        b,
        range: { start: a.range.start, end: b.range.end },
      };
    }
    return a;
  };

  const operand = (): WhenNode => {
    const tok = tokens[i++];
    if (!tok) throw new Error(`Bad when expression: ${source}`);
    const range: SourceRange = { start: tok.start, end: tok.end };
    if (/^["']/.test(tok.value)) return { t: "lit", value: unquoteString(tok.value), range };
    if (/^-?\d/.test(tok.value)) return { t: "lit", value: Number(tok.value), range };
    return { t: "lit", value: tok.value, range };
  };

  const unary = (): WhenNode => {
    const tok = tokens[i++];
    if (!tok) throw new Error(`Bad when expression: ${source}`);
    const range: SourceRange = { start: tok.start, end: tok.end };
    if (tok.value === "!") {
      const x = unary();
      return { t: "not", x, range: { start: tok.start, end: x.range.end } };
    }
    if (tok.value === "(") {
      const x = orExpr();
      const close = tokens[i++];
      if (close?.value !== ")") throw new Error(`Bad when expression: ${source}`);
      return x;
    }
    if (/^["']/.test(tok.value)) return { t: "lit", value: unquoteString(tok.value), range };
    if (/^-?\d/.test(tok.value)) return { t: "lit", value: Number(tok.value), range };
    if (tok.value === "true") return { t: "lit", value: true, range };
    if (tok.value === "false") return { t: "lit", value: false, range };
    if (comparisonOps.has(tok.value) || tok.value === "&&" || tok.value === "||" || tok.value === ")") {
      throw new Error(`Bad when expression: ${source}`);
    }
    return { t: "id", name: tok.value, range };
  };

  const node = orExpr();
  if (i < tokens.length) throw new Error(`Bad when expression: ${source}`);
  return node;
}

const cache = new Map<string, WhenNode | null>();

function parsed(expression: string): WhenNode | null {
  let node = cache.get(expression);
  if (node === undefined) {
    try {
      node = parseWhen(expression);
    } catch {
      node = null;
    }
    cache.set(expression, node);
  }
  return node;
}

function evalNode(node: WhenNode, read: ContextReader): unknown {
  switch (node.t) {
    case "id":
      return read(node.name);
    case "lit":
      return node.value;
    case "not":
      return !evalNode(node.x, read);
    case "and":
      return !!evalNode(node.a, read) && !!evalNode(node.b, read);
    case "or":
      return !!evalNode(node.a, read) || !!evalNode(node.b, read);
    case "cmp": {
      const a = evalNode(node.a, read);
      const b = evalNode(node.b, read);
      switch (node.op) {
        case "==":
          return String(a) === String(b);
        case "!=":
          return String(a) !== String(b);
        case ">":
          return Number(a) > Number(b);
        case "<":
          return Number(a) < Number(b);
        case ">=":
          return Number(a) >= Number(b);
        default:
          return Number(a) <= Number(b);
      }
    }
  }
}

/**
 * Evaluate a context expression: `a && !b`, `activeNoteKind == canvas`,
 * `spaceCount > 1`. Empty = true; a malformed expression = false.
 *
 * Pure and synchronous: caches the parsed syntax tree and reads live context
 * values on every evaluation. Safe to call before extensions activate.
 */
export function evaluateWhen(
  expression: string | undefined,
  read: ContextReader,
): boolean {
  if (!expression?.trim()) return true;
  const node = parsed(expression);
  return node ? !!evalNode(node, read) : false;
}
