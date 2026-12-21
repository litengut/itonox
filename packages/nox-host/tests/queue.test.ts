import { describe, expect, it } from "vitest";
import { createWriteQueue } from "../src/queue";

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("write queue", () => {
  it("runs operations one at a time, in the order they were queued", async () => {
    const queue = createWriteQueue();
    const log: string[] = [];
    const slow = queue(async () => {
      log.push("slow start");
      await tick();
      log.push("slow end");
      return 1;
    });
    const fast = queue(async () => {
      log.push("fast");
      return 2;
    });
    expect(await Promise.all([slow, fast])).toEqual([1, 2]);
    expect(log).toEqual(["slow start", "slow end", "fast"]);
  });

  it("keeps going after an operation fails, and still rejects that caller", async () => {
    const queue = createWriteQueue();
    const failed = queue(async () => {
      throw new Error("disk full");
    });
    const next = queue(async () => "saved");
    await expect(failed).rejects.toThrow("disk full");
    await expect(next).resolves.toBe("saved");
  });

  it("does not start an operation before the earlier ones have finished", async () => {
    const queue = createWriteQueue();
    let release!: () => void;
    const held = queue(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    let started = false;
    const later = queue(async () => {
      started = true;
    });
    await tick();
    expect(started).toBe(false);
    release();
    await held;
    await later;
    expect(started).toBe(true);
  });
});
