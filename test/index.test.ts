import { describe, expect, it } from "vitest";

import { clamp } from "../src/index.ts";

describe("clamp", () => {
  it("limits a value to the given range", () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(0.5, 0, 1)).toBe(0.5);
  });
});
