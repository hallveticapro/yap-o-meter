import { describe, expect, it } from "vitest";
import { calculateVolumeLevel } from "./audio-level";

describe("calculateVolumeLevel", () => {
  it("returns zero for empty data", () => {
    expect(calculateVolumeLevel(new Uint8Array(), 5)).toBe(0);
  });

  it("scales frequency data into a clamped percentage", () => {
    const data = new Uint8Array([255, 255, 255, 255]);
    expect(calculateVolumeLevel(data, 5)).toBe(100);
  });

  it("applies lower sensitivity without returning negative values", () => {
    const data = new Uint8Array([20, 20, 20, 20]);
    expect(calculateVolumeLevel(data, 1)).toBeGreaterThanOrEqual(0);
    expect(calculateVolumeLevel(data, 1)).toBeLessThan(
      calculateVolumeLevel(data, 5),
    );
  });

  it("is bounded and monotone for every uniform byte magnitude and sensitivity", () => {
    const previous = new Float64Array(256);
    for (let sensitivity = 1; sensitivity <= 10; sensitivity++) {
      let quieter = 0;
      for (let bin = 0; bin <= 255; bin++) {
        const level = calculateVolumeLevel(new Uint8Array(128).fill(bin), sensitivity);
        if (!(level >= previous[bin] && level >= quieter && level <= 100)) {
          throw new Error(`Invalid volume ${level} at magnitude ${bin} and sensitivity ${sensitivity}`);
        }
        previous[bin] = quieter = level;
      }
    }
  });

  it("keeps silence at zero and survives non-finite or negative device preferences", () => {
    for (const sensitivity of [-42, NaN, Infinity, -Infinity]) {
      expect(calculateVolumeLevel(new Uint8Array([0]), sensitivity)).toBe(0);
      const level = calculateVolumeLevel(new Uint8Array([10, 20]), sensitivity);
      expect(level).toBeGreaterThanOrEqual(0);
      expect(level).toBeLessThanOrEqual(100);
    }
  });

  it("gives identical readings for repeated or permuted frequency bins", () => {
    const data = new Uint8Array([2, 16, 0, 20, 8]);
    for (let sensitivity = 1; sensitivity <= 10; sensitivity++) {
      const reference = calculateVolumeLevel(data, sensitivity);
      expect(calculateVolumeLevel(data.slice().reverse(), sensitivity)).toBe(reference);
      expect(calculateVolumeLevel(new Uint8Array([...data, ...data]), sensitivity)).toBe(reference);
    }
  });
});
