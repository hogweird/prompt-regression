import { describe, expect, it } from "vitest";
import { mapPool } from "../src/pool.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("mapPool", () => {
  it("keeps order and respects the limit", async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapPool([30, 5, 20, 1, 10], 2, async (ms, i) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await sleep(ms);
      inFlight--;
      return i * 10;
    });
    expect(out).toEqual([0, 10, 20, 30, 40]);
    expect(peak).toBe(2);
  });

  it("handles empty input", async () => {
    expect(await mapPool([], 4, async () => 1)).toEqual([]);
  });
});
