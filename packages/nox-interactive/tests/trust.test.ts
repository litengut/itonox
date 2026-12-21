import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isTrusted, sourceHash, trustSource } from "../src/renderer/trust";

describe("interactive trust", () => {
  it("binds approval to both source and effective permissions", async () => {
    const id = "note-trust-test";
    const source = "export default () => <div>Hi</div>;";
    await trustSource(id, source, []);
    expect(isTrusted(id, source, [])).toBe(true);
    expect(isTrusted(id, source, undefined)).toBe(true);
    expect(isTrusted(id, source, ["notes:write"])).toBe(false);
    expect(await sourceHash(source, [])).not.toBe(
      await sourceHash(source, ["notes:write"]),
    );

    await trustSource(id, source, ["notes:write"]);
    expect(isTrusted(id, source, ["notes:write"])).toBe(true);
    expect(isTrusted(id, source + " ", ["notes:write"])).toBe(false);
  });

  it("hashes the versioned approval text with SHA-256", async () => {
    const source = "export default () => <div />;\n";
    expect(await sourceHash(source, ["notes:write"])).toBe(
      createHash("sha256")
        .update(`v2\0notes:write\0${source}`)
        .digest("hex"),
    );
  });
});
