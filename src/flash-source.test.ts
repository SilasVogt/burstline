import { expect, test } from "bun:test";
import { burstSquare, locateFlash } from "../lakebed/shared/flash-source";
import {
  burstAt,
  flashScore,
  isFlash,
  reviewTime,
} from "../lakebed/shared/signal";

const dark = new Uint8ClampedArray(128 * 96 * 4).fill(20);
function illuminate(
  frame: Uint8ClampedArray,
  x: number,
  y: number,
  w: number,
  h: number,
  value: number,
) {
  for (let row = y; row < y + h; row++) {
    const p = (row * 128 + x) * 4;
    frame.fill(value, p, p + w * 4);
  }
}

test.each([
  [0, 72, 128, 24, 100],
  [0, 0, 128, 96, 230],
  [40, 82, 30, 3, 200],
])(
  "indirect light at (%i, %i) can be timed without inventing a position",
  (x, y, w, h, level) => {
    const lit = dark.slice();
    illuminate(lit, x, y, w, h, level);
    expect(isFlash(1, flashScore(lit, dark).score, 0)).toBe(true);
    expect(locateFlash(lit, dark)).toEqual({ kind: "diffuse" });
  },
);

test("a visible source wins over a brighter ground reflection and a steady lamp", () => {
  const before = dark.slice();
  illuminate(before, 17, 51, 10, 10, 255);
  const lit = before.slice();
  illuminate(lit, 0, 68, 128, 28, 255);
  illuminate(lit, 98, 28, 6, 6, 210);
  expect(locateFlash(lit, before)).toEqual({
    kind: "visible",
    x: 101 / 128,
    y: 31 / 96,
    w: 6 / 128,
    h: 6 / 96,
  });
});

test("low bursts are located even at the edge of the frame", () => {
  const lit = dark.slice();
  illuminate(lit, 0, 90, 4, 6, 235);
  expect(locateFlash(lit, dark)).toMatchObject({
    kind: "visible",
    x: 2 / 128,
    y: 93 / 96,
  });
});

test("a small highlight in a broad glow needs contrast against its surroundings", () => {
  const lit = dark.slice();
  illuminate(lit, 0, 60, 128, 36, 140);
  illuminate(lit, 60, 75, 5, 5, 215);
  expect(locateFlash(lit, dark).kind).toBe("diffuse");
});

const source = { kind: "visible" as const, x: 0.25, y: 0.75, w: 0.03, h: 0.04 };
test("the newest flash wins even if the list has been edited", () => {
  const pairs = [{ flash: 1, source }, { flash: 1.55, source }, { flash: 1.4 }];
  expect(burstAt(pairs, 1.15)).toBe(0);
  expect(burstAt(pairs, 1.45)).toBe(2);
  expect(burstAt(pairs, 1.7)).toBe(1);
  expect(burstAt(pairs, 2.7)).toBe(-1);
});
test("review pauses closer to the flash when there is no visible source", () => {
  expect(reviewTime({ flash: 1, source: { kind: "diffuse" } }, 3)).toBeCloseTo(
    1.02,
  );
  expect(reviewTime({ flash: 1, source }, 3)).toBeCloseTo(1.16);
  expect(reviewTime({ flash: 1, source }, 1.05)).toBeLessThan(1.05);
});
test("a portrait video uses only the visible picture inside a wider player", () => {
  const box = burstSquare(source, 1080, 1920, 360, 240);
  expect(box.left + box.side / 2).toBeCloseTo(180 - 135 / 4);
  expect(box.top + box.side / 2).toBeCloseTo(180);
  expect(box.above).toBe(true);
});
test("an edge marker stays inside a letterboxed video with its label below", () => {
  const box = burstSquare({ ...source, x: 1, y: 0 }, 1920, 1080, 320, 220);
  expect(box.left + box.side).toBeCloseTo(320);
  expect(box.top).toBeCloseTo(20);
  expect(box.above).toBe(false);
  expect(box.labelY).toBe(box.top + box.side);
});
