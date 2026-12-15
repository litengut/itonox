import type { ContextReader } from "./types";

type Node =
  | { t: "id"; name: string }
  | { t: "lit"; value: string | number | boolean }
  | { t: "not"; x: Node }
  | { t: "and" | "or"; a: Node; b: Node }
  | { t: "cmp"; op: string; a: Node; b: Node };

const tokenRe =
  /\s*(&&|\|\||==|!=|>=|<=|>|<|!|\(|\)|"[^"]*"|'[^']*'|-?\d+(?:\.\d+)?|[A-Za-z_][\w.\-]*)/y;

function tokenize(source: string): string[] {
  const out: string[] = [];
  let pos = 0;
  while (pos < source.length) {
    if (/^\s*$/.test(source.slice(pos))) break;
    tokenRe.lastIndex = pos;
    const m = tokenRe.exec(source);
    if (!m) throw new Error(`Bad when expression: ${source}`);
    out.push(m[1]!);
    pos = tokenRe.lastIndex;
  }
  return out;
}

function parse(source: string): Node {
  const tokens = tokenize(source);
  let i = 0;
  const peek = () => tokens[i];
  const orExpr = (): Node => {
    let a = andExpr();
    while (peek() === "||") {
      i++;
      a = { t: "or", a, b: andExpr() };
    }
    return a;
  };
  const andExpr = (): Node => {
    let a = cmpExpr();
    while (peek() === "&&") {
      i++;
      a = { t: "and", a, b: cmpExpr() };
    }
    return a;
  };
  const cmpExpr = (): Node => {
    const a = unary();
    const op = peek();
    if (op && ["==", "!=", ">", "<", ">=", "<="].includes(op)) {
      i++;
      return { t: "cmp", op, a, b: operand() };
    }
    return a;
  };
  const operand = (): Node => {
    const tok = tokens[i++];
    if (tok === undefined) throw new Error(`Bad when expression: ${source}`);
    if (/^["']/.test(tok)) return { t: "lit", value: tok.slice(1, -1) };
    if (/^-?\d/.test(tok)) return { t: "lit", value: Number(tok) };
    return { t: "lit", value: tok }; // bare word
  };
  const unary = (): Node => {
    const tok = tokens[i++];
    if (tok === undefined) throw new Error(`Bad when expression: ${source}`);
    if (tok === "!") return { t: "not", x: unary() };
    if (tok === "(") {
      const x = orExpr();
      if (tokens[i++] !== ")") throw new Error(`Bad when expression: ${source}`);
      return x;
    }
    if (/^["']/.test(tok)) return { t: "lit", value: tok.slice(1, -1) };
    if (/^-?\d/.test(tok)) return { t: "lit", value: Number(tok) };
    if (tok === "true") return { t: "lit", value: true };
    if (tok === "false") return { t: "lit", value: false };
    return { t: "id", name: tok };
  };
  const node = orExpr();
  if (i < tokens.length) throw new Error(`Bad when expression: ${source}`);
  return node;
}

const cache = new Map<string, Node | null>();

function parsed(expression: string): Node | null {
  let node = cache.get(expression);
  if (node === undefined) {
    try {
      node = parse(expression);
    } catch {
      node = null;
    }
    cache.set(expression, node);
  }
  return node;
}

function value(node: Node, read: ContextReader): unknown {
  switch (node.t) {
    case "id":
      return read(node.name);
    case "lit":
      return node.value;
    case "not":
      return !value(node.x, read);
    case "and":
      return !!value(node.a, read) && !!value(node.b, read);
    case "or":
      return !!value(node.a, read) || !!value(node.b, read);
    case "cmp": {
      const a = value(node.a, read);
      const b = value(node.b, read);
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
 */
export function evaluateWhen(
  expression: string | undefined,
  read: ContextReader,
): boolean {
  if (!expression?.trim()) return true;
  const node = parsed(expression);
  return node ? !!value(node, read) : false;
}
