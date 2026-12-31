import { test, expect } from "bun:test";
import {
  accumulateEnergy,
  flashScore,
  metres,
  onsets,
  pairEvents,
} from "./signal";
test("distance changes with air temperature", () => {
  const pair = { flash: 1, boom: 3 };
  expect(metres(pair, 20)).toBe(687);
  expect(metres(pair, 0)).toBe(663);
});
test("rejects simultaneous, stale and late sounds without reusing booms", () => {
  expect(pairEvents([1, 1.1, 2, 14], [0.9, 1.01, 1.6, 13, 16])).toEqual([
    { flash: 1, boom: 1.6 },
    { flash: 14, boom: 16 },
  ]);
});
test("a steady floor and one sustained boom give one onset", () => {
  const bins = new Float32Array(200).fill(0.01);
  bins.fill(0.5, 44, 132);
  expect(onsets(bins)).toEqual([0.44]);
  expect(onsets(new Float32Array(200))).toEqual([]);
});
test("localizes a small flash and ignores fading", () => {
  const a = new Uint8ClampedArray(128 * 96 * 4);
  const b = a.slice();
  for (let i = 0; i < 8; i++) b.fill(220, i * 512, i * 512 + 32);
  expect(flashScore(b, a)).toEqual({ score: 220, x: 1 / 32, y: 1 / 24 });
  expect(flashScore(a, b).score).toBe(0);
});
test("an isolated right-channel boom survives stereo analysis", () => {
  const levels = new Float32Array(20);
  const right = new Float32Array(100);
  right.fill(0.8, 50, 80);
  accumulateEnergy(levels, 0, 1000, [new Float32Array(100), right]);
  expect(onsets(levels.map(Math.sqrt))).toEqual([0.05]);
});
