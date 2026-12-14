import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isTrusted, sha256Hex, sourceHash, trustSource } from "../src/renderer/trust";

describe("interactive trust", () => {
  it("computes standard SHA-256 digests", () => {
    for (const sample of ["", "hello", "export default () => <div />;\n".repeat(20)]) {
      expect(sha256Hex(sample)).toBe(
        createHash("sha256").update(sample).digest("hex"),
      );
    }
  });

  it("binds approval to both source and effective permissions", () => {
    const id = "note-trust-test";
    const source = "export default () => <div>Hi</div>;";
    trustSource(id, source, []);
    expect(isTrusted(id, source, [])).toBe(true);
    expect(isTrusted(id, source, undefined)).toBe(true);
    expect(isTrusted(id, source, ["notes:write"])).toBe(false);
    expect(sourceHash(source, [])).not.toBe(sourceHash(source, ["notes:write"]));

    trustSource(id, source, ["notes:write"]);
    expect(isTrusted(id, source, ["notes:write"])).toBe(true);
    expect(isTrusted(id, source + " ", ["notes:write"])).toBe(false);
  });
});
