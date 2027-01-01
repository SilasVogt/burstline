import { expect, test } from "bun:test";
import { burstSquare } from "../lakebed/shared/flash-source";
import { FlashDetector } from "../lakebed/shared/detector";
import {
  burstAt,
  markers,
  matchDetections,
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

function detect(...frames: Uint8ClampedArray[]) {
  const detector = new FlashDetector();
  frames.forEach((frame, i) => detector.add(i / 30, frame));
  return detector.results();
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
    expect(detect(dark, lit).map((d) => d.source)).toEqual([
      { kind: "diffuse" },
    ]);
  },
);

test("a visible source wins over a brighter ground reflection and a steady lamp", () => {
  const before = dark.slice();
  illuminate(before, 17, 51, 10, 10, 255);
  const lit = before.slice();
  illuminate(lit, 0, 68, 128, 28, 255);
  illuminate(lit, 98, 28, 6, 6, 210);
  expect(detect(before, lit).map((d) => d.source)).toEqual([
    {
      kind: "visible",
      x: 101 / 128,
      y: 31 / 96,
      w: 6 / 128,
      h: 6 / 96,
    },
  ]);
});

test("low bursts are located even at the edge of the frame", () => {
  const lit = dark.slice();
  illuminate(lit, 0, 90, 4, 6, 235);
  expect(detect(dark, lit)[0].source).toMatchObject({
    kind: "visible",
    x: 2 / 128,
    y: 93 / 96,
  });
});

test("a small highlight in a broad glow needs contrast against its surroundings", () => {
  const lit = dark.slice();
  illuminate(lit, 0, 60, 128, 36, 140);
  illuminate(lit, 60, 75, 5, 5, 215);
  expect(detect(dark, lit)[0].source.kind).toBe("diffuse");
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

test("two simultaneous sources keep independent boxes and booms", () => {
  const frame = dark.slice();
  illuminate(frame, 20, 20, 7, 7, 255);
  illuminate(frame, 98, 21, 2, 2, 137);
  const detections = detect(dark, frame, frame, dark);
  expect(detections.map((d) => d.flash)).toEqual([1 / 30, 1 / 30]);
  const audio = new Float32Array(200);
  audio[40] = 0.8;
  audio[58] = 0.5;
  const pairs = matchDetections(detections, audio, 2);
  expect(pairs.map((p) => p.boom)).toEqual([0.4, 0.58]);
  expect(pairs.every((p) => p.uncertain)).toBe(true);
  for (const selected of [0, 1]) {
    const boxes = markers(pairs, 0.18, selected, 1920, 1080, 350, 240);
    expect(boxes).toHaveLength(2);
    expect(boxes[0].index).toBe(selected);
    expect(boxes.find((b) => b.index === 0)?.square!.left).toBeLessThan(80);
    expect(boxes.find((b) => b.index === 1)?.square!.left).toBeGreaterThan(230);
  }
  audio[58] = 0;
  const single = matchDetections(detections, audio, 2);
  expect(single.map((p) => p.boom)).toEqual([0.4, undefined]);
  expect(single[0].uncertain).toBe(true);
  expect(markers(single, 0.18, -1, 1920, 1080, 350, 240)).toHaveLength(2);
});

test("distant flashes survive a bright burst and its expanding sparks", () => {
  const first = dark.slice(),
    second = dark.slice();
  illuminate(first, 25, 30, 8, 8, 255);
  illuminate(second, 18, 26, 3, 3, 190);
  illuminate(second, 36, 29, 3, 3, 190);
  illuminate(second, 100, 24, 3, 2, 127);
  expect(detect(dark, first, second).map((d) => d.flash)).toEqual([
    1 / 30,
    2 / 30,
  ]);
});

test("separate bursts can return to the same spot", () => {
  const bright = dark.slice();
  illuminate(bright, 30, 24, 5, 5, 230);
  expect(
    detect(dark, bright, ...Array(36).fill(dark), bright).map((d) => d.flash),
  ).toEqual([1 / 30, 38 / 30]);
});

test("blinking balcony lights and hand shake do not hide a small burst", () => {
  const detector = new FlashDetector();
  for (let n = 0; n < 90; n++) {
    const frame = dark.slice();
    const shift = n % 4 === 0 ? 1 : 0;
    for (let i = 0; i < 5; i++) {
      const light = n % 12 < 7 ? 255 : 50;
      illuminate(frame, 88 + i * 4 + shift, 57, 3, 5, light);
    }
    if (n === 30) illuminate(frame, 21, 24, 2, 2, 145);
    detector.add(n / 30, frame);
  }
  expect(detector.results()).toMatchObject([
    { flash: 1, source: { kind: "visible", x: 22 / 128 } },
  ]);
});

test("a pan moves the box with the scene and does not turn lamps into bursts", () => {
  const detector = new FlashDetector();
  for (let n = 0; n < 7; n++) {
    const frame = dark.slice();
    for (let i = 0; i < 9; i++) {
      illuminate(frame, 10 + i * 11 + n * 2, 50 + (i % 4) * 6, 5, 6, 205);
    }
    if (n === 1) illuminate(frame, 34, 20, 4, 4, 218);
    detector.add(n / 30, frame);
  }
  const pairs = detector.results();
  expect(pairs).toHaveLength(1);
  const start = markers(pairs, 1 / 30, -1, 128, 96, 384, 288)[0].square!;
  const end = markers(pairs, 6 / 30, -1, 128, 96, 384, 288)[0].square!;
  expect(end.left - start.left).toBeCloseTo(30);
  expect(markers(pairs, 1, -1, 128, 96, 384, 288)).toEqual([]);
});

test("a selected burst stays in focus when another appears during a seek", () => {
  const pairs = [
    { flash: 1, source },
    { flash: 1.13, source: { ...source, x: 0.46 } },
  ];
  const active = markers(pairs, 1.16, 0, 1920, 1080, 320, 220);
  expect(active.map((b) => b.index)).toEqual([0, 1]);
  expect(active[1].compact).toBe(true);
  expect(markers(pairs, 1.16, -1, 1920, 1080, 320, 220)[0].index).toBe(1);
});

test("lights that start dark and blink back in the same shape are filtered", () => {
  const lamp = dark.slice();
  for (let y = 48; y < 55; y++)
    for (let x = 91; x < 98; x++)
      lamp.set([44, 184, 255, 255], 4 * (128 * y + x));
  const frames = Array.from({ length: 90 }, (_, i) =>
    i % 12 < 6 ? dark : lamp,
  );
  expect(detect(...frames)).toEqual([]);
});

test.each([true, false])(
  "a moving reflection does not create extra bursts (rotated %s)",
  (rotated) => {
    const frames = [dark];
    for (let i = 0; i < 6; i++) {
      const frame = dark.slice();
      if (!i) illuminate(frame, 20, 20, 5, 5, 254);
      else {
        const offset = 14 + 6 * i;
        illuminate(
          frame,
          20 + (rotated ? offset : 0),
          20 + (rotated ? 0 : offset),
          5,
          4,
          162,
        );
      }
      frames.push(frame);
    }
    const detector = new FlashDetector();
    frames.forEach((frame, i) => detector.add(i / 20, frame));
    expect(detector.results().map((d) => d.flash)).toEqual([0.05]);
  },
);

test("a dim burst far across the same row is independent of the first", () => {
  const first = dark.slice(),
    second = dark.slice();
  illuminate(first, 18, 30, 5, 5, 250);
  illuminate(second, 87, 31, 3, 3, 155);
  expect(detect(dark, first, ...Array(9).fill(dark), second)).toHaveLength(2);
});

test("the lower label moves out of the way of a burst directly above", () => {
  const pairs = [
    { flash: 1, source: { ...source, y: 0.1 } },
    { flash: 1, source: { ...source, y: 0.31 } },
  ];
  const active = markers(pairs, 1.15, 1, 128, 96, 384, 288);
  expect(active[0].square?.above).toBe(false);
  expect(active[0].square!.labelY).toBeGreaterThan(active[0].square!.top);
});

test("the upper label can move above its square to clear a lower burst", () => {
  const pairs = [0.2, 0.44].map((y) => ({
    flash: 1,
    source: { ...source, x: 0.5, y },
  }));
  const alone = markers([pairs[0]], 1.15, 0, 128, 96, 384, 288);
  expect(alone[0].square?.above).toBe(false);
  const [upper, lower] = markers(pairs, 1.15, 0, 128, 96, 384, 288);
  expect(upper.square?.above).toBe(true);
  expect(upper.square!.labelY).toBe(upper.square!.top);
  expect(lower.square?.above).toBe(false);
});

test("a visible burst leaves room above for the off-screen label", () => {
  const pairs = [
    { flash: 1, source: { kind: "diffuse" as const } },
    { flash: 1, source: { ...source, x: 0.5, y: 0.28 } },
  ];
  const active = markers(pairs, 1.15, 0, 128, 96, 384, 288);
  expect(active[1].square?.above).toBe(false);
});

test("two compact flashes at the same spot survive a dark interval", () => {
  const shell = dark.slice();
  illuminate(shell, 40, 28, 5, 4, 236);
  const frames = [
    dark,
    ...Array(12).fill(shell),
    ...Array(15).fill(dark),
    shell,
  ];
  const pairs = detect(...frames);
  expect(pairs.map((p) => p.flash)).toEqual([1 / 30, 28 / 30]);
  expect(detect(dark, ...Array(17).fill(shell))).toHaveLength(1);
  expect(detect(dark, shell, ...Array(14).fill(dark), shell)).toHaveLength(2);
});

test.each([20, 34])(
  "a second shell %i pixels along a row needs evidence of motion to be a reflection",
  (offset) => {
    const first = dark.slice(),
      second = dark.slice();
    illuminate(first, 18, 30, 5, 5, 250);
    illuminate(second, 18 + offset, 30, 5, 5, 156);
    expect(detect(dark, first, ...Array(7).fill(dark), second)).toHaveLength(2);
  },
);

test("an edit or diffuse flash leaves other active boxes in view", () => {
  const first = { flash: 1, source };
  const next = { flash: 1.1 };
  expect(
    markers([first, next], 1.2, 1, 128, 96, 384, 288).map((m) => m.index),
  ).toEqual([0]);
  const diffuse = { flash: 1.1, source: { kind: "diffuse" as const } };
  const active = markers([first, diffuse], 1.2, 1, 128, 96, 384, 288);
  expect(active[0].square).toBeNull();
  expect(active[1].square).not.toBeNull();
  expect(burstAt([first, first], 1.2)).toBe(0);
});
