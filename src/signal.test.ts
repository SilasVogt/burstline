import { test, expect } from "bun:test";
import { FlashDetector } from "../lakebed/shared/detector";
import {
  align,
  accumulateEnergy,
  metres,
  onsets,
  pairEvents,
} from "../lakebed/shared/signal";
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
  const detector = new FlashDetector();
  detector.add(0, a);
  detector.add(0.1, b);
  detector.add(0.2, a);
  expect(detector.results()).toMatchObject([
    {
      flash: 0.1,
      peak: 220,
      source: { kind: "visible", x: 1 / 32, y: 1 / 24 },
    },
  ]);
});
test("an isolated right-channel boom survives stereo analysis", () => {
  const levels = new Float32Array(20);
  const right = new Float32Array(100);
  right.fill(0.8, 50, 80);
  accumulateEnergy(levels, 0, 1000, [new Float32Array(100), right]);
  expect(onsets(levels.map(Math.sqrt))).toEqual([0.05]);
});
test("a missed boom does not shift later matches", () => {
  expect(pairEvents([1, 4, 7, 10], [2.4, 8.4, 11.4])).toEqual([
    { flash: 1, boom: 2.4 },
    { flash: 7, boom: 8.4 },
    { flash: 10, boom: 11.4 },
  ]);
});
test("an extra flash can be skipped", () => {
  expect(
    pairEvents([1, 1.5, 5, 9, 13], [2.4, 6.4, 10.4, 14.4]).map((p) => p.flash),
  ).toEqual([1, 5, 9, 13]);
});
test("one loud noise does not mask a distant boom", () => {
  const levels = new Float32Array(400).fill(0.001);
  levels[30] = 1;
  levels[220] = 0.02;
  expect(onsets(levels)).toEqual([0.3, 2.2]);
});
test("unmatched flashes stay visible without an invented distance", () => {
  const rows = align([1, 4, 7, 10], [2.4, 8.4, 11.4]);
  expect(rows[1].boom).toBeUndefined();
  expect(metres(rows[1], 20)).toBeUndefined();
  expect(rows[0].uncertain).toBe(false);
});
test("codec pre-echo does not advance an onset", () => {
  const levels = new Float32Array(40);
  levels[20] = 0.001;
  levels[21] = 0.1;
  expect(onsets(levels)).toEqual([0.21]);
});
test("clean alternating bursts take priority over repeated shifted delays", () => {
  const pairs = pairEvents([1, 4.1, 6.9], [1.6, 5, 8.1]);
  expect(pairs.map((pair) => metres(pair, 20))).toEqual([206, 309, 412]);
});
test.each([9.5, 20])(
  "a trailing sound at %d s cannot displace valid matches",
  (time) => {
    const pairs = pairEvents([1, 4.1, 6.9], [1.6, 5, 8.1, time]);
    expect(pairs.map((pair) => metres(pair, 20))).toEqual([206, 309, 412]);
  },
);
test("a missing final boom forces alignment to prioritize match count over similar delays", () => {
  const pairs = pairEvents([1, 4.1, 6.9, 12], [0.5, 1.6, 5, 8.1]);
  expect(pairs.map((pair) => metres(pair, 20))).toEqual([206, 309, 412]);
});
test("leading noise and a trailing echo cannot shift isolated bursts", () => {
  const pairs = pairEvents([1, 4.1, 6.9], [0.5, 1.6, 5, 8.1, 9.5]);
  expect(pairs.map((pair) => metres(pair, 20))).toEqual([206, 309, 412]);
});
test("a leading sound alone does not shift valid matches", () => {
  const pairs = pairEvents([1, 4.1, 6.9], [0.5, 1.6, 5, 8.1]);
  expect(pairs.map((pair) => metres(pair, 20))).toEqual([206, 309, 412]);
});
test.each([true, false])(
  "recording mid-show with final boom present: %s",
  (complete) => {
    const sounds = [1.4, 4.4, 7.4, 10.6];
    if (complete) sounds.push(13.4);
    const rows = align([1, 4, 7.2, 10], sounds);
    expect(rows.map((row) => metres(row, 20))).toEqual([
      1168,
      1168,
      1168,
      complete ? 1168 : undefined,
    ]);
    expect(
      rows
        .filter((row) => row.boom !== undefined)
        .every((row) => row.uncertain),
    ).toBe(true);
  },
);
test("a long recorded tail rules out a delay that would need a clipped boom", () => {
  const rows = align([1, 4, 7.2, 10], [1.4, 4.4, 7.4, 10.6], 16);
  expect(rows.map((row) => row.boom)).toEqual([1.4, 4.4, 7.4, 10.6]);
});
test.each([false, true])(
  "a stray sound after the first flash does not shift overlapping bursts (clipped: %s)",
  (clipped) => {
    const flashes = [1, 3.1, 5.3];
    if (clipped) flashes.push(7.4);
    const rows = align(flashes, [1.5, 3.5, 5.6, 7.8], 8);
    expect(rows.slice(0, 3).map((row) => row.boom)).toEqual([3.5, 5.6, 7.8]);
    expect(rows.slice(0, 3).every((row) => row.uncertain)).toBe(true);
    if (clipped) expect(rows[3].boom).toBeUndefined();
  },
);
test("steady spacing does not shift a complete sequence by one boom", () => {
  const rows = align([1, 4, 7, 10], [2.4, 5.5, 8.5, 11.5], 13);
  expect(rows.map((row) => metres(row, 20))).toEqual([481, 515, 515, 515]);
  const sounds = [1.8, 3.9, 5.9, 7.9, 9.9];
  expect(align([1, 3, 5, 7, 9], sounds, 11).map((row) => row.boom)).toEqual(
    sounds,
  );
});
test("a missed boom in a steady sequence leaves only that burst unmatched", () => {
  for (const flashes of [
    [1, 4, 7, 10, 13],
    [1, 3, 5, 7, 9, 11],
  ]) {
    const delay = flashes.length === 5 ? 1.4 : 0.5;
    const sounds = flashes.map((f) => f + delay);
    for (let missed = 0; missed < flashes.length; missed++) {
      const rows = align(
        flashes,
        sounds.filter((_, i) => i !== missed),
        flashes.at(-1)! + 2,
      );
      expect(rows.map((row) => row.boom)).toEqual(
        sounds.map((t, i) => (i === missed ? undefined : t)),
      );
    }
  }
});
test("steady bursts preserve their earlier booms with a clipped ending or a trailing echo", () => {
  const sounds = [1.5, 4.6, 7.6, 10.6];
  const clipped = align([1, 4, 7, 10, 13], sounds, 13.5);
  expect(clipped.map((row) => row.boom)).toEqual([...sounds, undefined]);
  const echo = align([1, 4, 7, 10], [...sounds, 13.6], 14);
  expect(echo.map((row) => row.boom)).toEqual(sounds);
});
test("a lossless trim does not turn a preroll flash into a visible burst", () => {
  const detector = new FlashDetector();
  const dark = new Uint8ClampedArray(128 * 96 * 4);
  const lit = dark.slice().fill(220, 0, 8 * 4);
  detector.add(-0.4, dark);
  detector.add(-0.3, lit);
  detector.add(-0.1, dark);
  lit.fill(220, 8 * 4, 128 * 4);
  detector.add(0, lit);
  expect(detector.results().map((d) => d.flash)).toEqual([0]);
});
test("a stray noise before the last boom does not override a consistent delay", () => {
  const rows = align([1, 4.2, 7.9, 11], [2.4, 5.6, 9.3, 11.5, 12.4], 16);
  expect(rows.map((p) => metres(p, 20))).toEqual([481, 481, 481, 481]);
  expect(rows[3].uncertain).toBe(true);
});

test("unrelated noise cannot drag a busy show several seconds out of sync", () => {
  const flashes = Array.from({ length: 25 }, (_, i) => 1 + i * 0.36);
  const sounds = flashes.map((t) => t + 0.24);
  // A stray noise, a missed boom, and a long trailing run of unrelated sounds.
  sounds.splice(8, 1);
  sounds.splice(3, 0, 2.25);
  sounds.push(10.3, 10.6, 11.1, 13.2, 15);
  const result = align(flashes, sounds, 16);
  expect(
    result.every((p) => p.boom === undefined || p.boom - p.flash < 1),
  ).toBe(true);
  expect(result.filter((p) => p.boom !== undefined).length).toBeGreaterThan(21);
});

test("an isolated earlier burst cannot change a distant barrage", () => {
  const flashes = [
    14, 14.3, 14.7, 14.9, 15.4, 15.7, 15.9, 16.3, 16.6, 16.9, 17.3, 17.6,
  ];
  const sounds = flashes.map((t) => t + 4);
  const rows = align([1, ...flashes], [2, ...sounds], 25);
  expect(rows.map((p) => p.boom)).toEqual([2, ...sounds]);
});

test("a dense finale cannot shift a clean alternating opening", () => {
  const flashes = [
    1, 4.1, 6.9, 9.5, 11.8, 24, 24.8, 25.6, 26.4, 27.2, 28, 28.8, 29.6,
  ];
  const sounds = [
    1.3, 4.7, 7.8, 10.7, 13.3, 26.5, 27.3, 28.1, 28.9, 29.7, 30.5, 31.3, 32.1,
  ];
  expect(align(flashes, sounds, 34).map((p) => p.boom)).toEqual(sounds);
});

test("a repeated cadence cannot override a complete alternating sequence", () => {
  const flashes = [1, 4.1, 6.9, 9.5, 11.8, 14.9, 17.7, 20.3, 22.6];
  const sounds = [1.3, 4.7, 7.8, 10.7, 13.3, 15.5, 18.6, 21.5, 24.1];
  expect(align(flashes, sounds, 28).map((p) => p.boom)).toEqual(sounds);
});

test("a long pause between groups does not shorten the recorded tail", () => {
  const flashes = [1, 4, 7.2, 10, 23];
  const sounds = [1.4, 4.4, 7.4, 10.6, 25];
  expect(align(flashes, sounds, 26).map((p) => p.boom)).toEqual(sounds);
});

test("a missing boom in a tight volley is not mistaken for a clipped ending", () => {
  const flashes = Array.from({ length: 12 }, (_, i) => 1 + i * 0.25);
  const sounds = flashes.map((t) => t + 0.24);
  const rows = align(
    flashes,
    sounds.filter((_, i) => i !== 3),
    sounds.at(-1),
  );
  expect(rows.map((p) => p.boom)).toEqual(
    sounds.map((t, i) => (i === 3 ? undefined : t)),
  );
});

test("equally supported delays and competing sounds are flagged for review", () => {
  const flashes = Array.from({ length: 10 }, (_, i) => i + 1);
  const sounds = flashes.slice(1).map((t) => t + 0.4);
  const tied = align(flashes, sounds, 16);
  expect(tied.map((p) => p.boom)).toEqual([undefined, ...sounds]);
  expect(tied.slice(1).every((p) => p.uncertain)).toBe(true);

  const alternating = flashes.map((t, i) => t + (i % 2 ? 0.34 : 0.14));
  alternating.splice(3, 0, 4.14);
  expect(align(flashes, alternating, 12)[3].uncertain).toBe(true);
});

test("an irregular volley a kilometre away keeps its full spread of delays", () => {
  const flashes = [1, 1.8, 2.3, 3.1, 4, 4.6, 5.5, 6.2, 7, 8.1];
  const sounds = [3.9, 4.9, 5.3, 6, 7.2, 7.7, 8.4, 9.3, 9.9, 11.2];
  expect(align(flashes, sounds, 13).map((p) => p.boom)).toEqual(sounds);
});

test.each([0.3, -0.1])(
  "a missing boom does not shift a volley with delays changing by %s s",
  (change) => {
    const flashes = Array.from({ length: 12 }, (_, i) => 1 + i * 0.5);
    const sounds = flashes.map(
      (t, i) => t + (change > 0 ? 0.3 : 2) + i * change,
    );
    const end = sounds.at(-1)! + 1;
    expect(align(flashes, sounds, end).map((p) => p.boom)).toEqual(sounds);
    const rows = align(
      flashes,
      sounds.filter((_, i) => i !== 4),
      end,
    );
    expect(rows.map((p) => p.boom)).toEqual(
      sounds.map((t, i) => (i === 4 ? undefined : t)),
    );
    expect(rows.every((p) => p.boom === undefined || p.uncertain)).toBe(true);
  },
);

test("a receding volley keeps every other match wherever one boom is missing", () => {
  const flashes = Array.from({ length: 12 }, (_, i) => 1 + i * 0.5);
  const sounds = flashes.map((t, i) => t + 0.3 + i * 0.3);
  const end = sounds.at(-1)! + 1;
  for (const missing of sounds.keys()) {
    const rest = sounds.filter((_, i) => i !== missing);
    const rows = align(flashes, rest, end);
    expect(rows.map((p) => p.boom)).toEqual(
      sounds.map((t, i) => (i === missing ? undefined : t)),
    );
    expect(rows.every((p) => p.boom === undefined || p.uncertain)).toBe(true);
  }
  // Sub-frame variation in detecting the second flash must not shift all 11 booms.
  flashes[1] += 0.02;
  expect(align(flashes, sounds.slice(1), end).map((p) => p.boom)).toEqual([
    undefined,
    ...sounds.slice(1),
  ]);
});

test("a volley with irregular spacing tolerates a missing or extra sound at either end", () => {
  const flashes = [1, 1.7, 2, 2.8, 3.2, 3.6, 4.4, 4.7, 5.5, 6, 6.7, 7];
  const sounds = flashes.map((t) => t + 2 - 0.2 * (t - 1));
  for (const missing of [0, sounds.length - 1]) {
    const rest = sounds.filter((_, i) => i !== missing);
    expect(align(flashes, rest, 10).map((p) => p.boom)).toEqual(
      sounds.map((t, i) => (i === missing ? undefined : t)),
    );
  }
  for (const noisy of [
    [1.3, ...sounds],
    [...sounds, 9.5],
  ]) {
    expect(align(flashes, noisy, 10).map((p) => p.boom)).toEqual(sounds);
  }
});

test.each([
  [1, 2.9, 3.1],
  [0.5, 1.6, 1.8],
])(
  "alternating distances at %s s spacing survive a missed boom and stray sound",
  (spacing, short, long) => {
    const flashes = Array.from({ length: 20 }, (_, i) => 1 + spacing * i);
    const sounds = flashes.map((t, i) => t + (i % 2 ? long : short));
    expect(align(flashes, sounds).map((p) => p.boom)).toEqual(sounds);
    const noisy = [1.25, ...sounds.filter((_, i) => i !== 9)];
    expect(align(flashes, noisy).map((p) => p.boom)).toEqual(
      sounds.map((t, i) => (i === 9 ? undefined : t)),
    );
  },
);

test.each([false, true])(
  "distant bursts with one stray sound and one missing boom (irregular: %s)",
  (irregular) => {
    const flashes = Array.from({ length: 40 }, (_, i) => {
      const jitter = irregular ? 0.25 * Math.sin(i * i * 1.13) : 0;
      return Math.round((1 + i + jitter) * 100) / 100;
    });
    const sounds = flashes.map((t) => t + 6.4);
    const noisy = [3, ...sounds.filter((_, i) => i !== 9)];
    expect(align(flashes, noisy, 48).map((p) => p.boom)).toEqual(
      sounds.map((t, i) => (i === 9 ? undefined : t)),
    );
  },
);
