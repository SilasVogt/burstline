import type { FlashSource } from "./flash-source";

export type Pair = {
  flash: number;
  boom?: number;
  uncertain?: boolean;
  source?: FlashSource;
};
// Give sparks time to expand, but show a short-lived reflection at onset.
export function reviewTime(pair: Pair, duration: number) {
  const offset = pair.source?.kind === "diffuse" ? 0.02 : 0.16;
  return Math.min(pair.flash + offset, Math.max(pair.flash, duration - 0.001));
}

// Edits and additions can leave the list out of order. An unlocated flash
// must also dismiss the previous square when it becomes the current event.
export function burstAt(pairs: Pair[], seconds: number) {
  let index = -1;
  for (let i = 0; i < pairs.length; i++) {
    const time = pairs[i].flash;
    if (
      time <= seconds + 0.01 &&
      seconds < time + 1 &&
      (index === -1 || time >= pairs[index].flash)
    )
      index = i;
  }
  return index;
}

export const metres = (pair: Pair, temp: number) =>
  pair.boom === undefined
    ? undefined
    : Math.round((pair.boom - pair.flash) * (331.3 + 0.606 * temp));

// A recording can start with booms from earlier bursts and finish before
// the last booms arrive. Look for a common delay across the visible sequence.
// Require close agreement (within about two 30 fps frames) before overriding
// an otherwise valid chronological alignment.
function sharedDelayPairs(flashes: number[], sounds: number[], end: number) {
  let best: { flash: number; boom: number }[] = [];
  // If a boom is missing, the first sound may belong to a later flash.
  // Try shorter delays first so periodic bursts do not shift by a full cycle.
  const delays = sounds.map((sound) => sound - flashes[0]);
  if (sounds.length < flashes.length) {
    for (let i = 1; i < flashes.length && flashes[i] < sounds[0] - 0.025; i++) {
      const delay = sounds[0] - flashes[i];
      if (delay <= 10) delays.unshift(delay);
    }
  }
  for (const delay of delays) {
    if (delay > 10) break;
    const pairs: typeof best = [];
    let j = 0;
    let gap = false;
    for (const flash of flashes) {
      const expected = flash + delay;
      while (j < sounds.length && sounds[j] < expected - 0.07) j++;
      const boom = sounds[j];
      if (
        boom === undefined ||
        boom > expected + 0.07 ||
        boom - flash <= 0.025 ||
        boom - flash > 10
      ) {
        if (expected > end) break;
        gap = true;
        continue;
      }
      pairs.push({ flash, boom });
      j++;
    }
    if (pairs.length < 3) continue;
    // Allow internal gaps only when the same delay explains every sound.
    if (pairs.length === sounds.length || pairs.length === flashes.length)
      return pairs;
    if (!gap && pairs.length > best.length) best = pairs;
  }
  return best;
}

export function pairEvents(
  flashes: number[],
  sounds: number[],
  end = sounds.at(-1) ?? 0,
) {
  if (!flashes.length) return [];
  // With ordered flashes, a sound too early for the first cannot match any.
  const first = sounds.findIndex((time) => time - flashes[0] > 0.025);
  if (first < 0) return [];
  if (first > 0) sounds = sounds.slice(first);

  const shared = sharedDelayPairs(flashes, sounds, end);
  // At a steady cadence even a one-burst shift can look like a shared delay.
  // Compare the alternating prefix too: the clip may end before the last boom.
  const prefix = flashes.slice(0, sounds.length);
  const delays = prefix.map((flash, i) => sounds[i] - flash);
  const alternating = delays.every(
    (delay, i) =>
      delay > 0.025 && delay <= 10 && sounds[i] < (flashes[i + 1] ?? Infinity),
  );
  if (alternating) {
    // When the longer alignment uses an extra sound, allow one outlier
    // in the shorter delays: that final sound may be an echo.
    const required =
      sounds.length > flashes.length
        ? Math.max(3, shared.length - 1)
        : shared.length;
    const supported = (delay: number) =>
      delays.filter((other) => Math.round(Math.abs(other - delay) * 1000) < 100)
        .length >= required;
    // An extra noise can arrive just before the last boom. Prefer a complete
    // shared sequence if the earlier alternating matches confirm its delay.
    if (
      shared.length === flashes.length &&
      supported(shared[0].boom - shared[0].flash)
    )
      return shared;
    if (!shared.length || delays.some(supported))
      return prefix.map((flash, i) => ({ flash, boom: sounds[i] }));
  }
  if (shared.length) return shared;

  // Score monotone one-to-one alignments. Either stream can skip an event.
  // Nearby flashes with similar delays provide evidence for a shared launch site.
  const options = flashes.map((f) =>
    sounds.filter((t) => t > f + 0.025 && t <= f + 10).map((t) => t - f),
  );
  // One match outweighs all possible similarity bonuses across the clip.
  const maxBonus = 3;
  const matchWeight = maxBonus * Math.min(flashes.length, sounds.length) + 1;
  const width = sounds.length + 1;
  const steps = new Uint8Array((flashes.length + 1) * width);
  let prev = new Int32Array(width);
  for (let i = 1; i <= flashes.length; i++) {
    const row = new Int32Array(width);
    const nearby = options.slice(Math.max(0, i - 5), i + 4);
    for (let j = 1; j < width; j++) {
      const index = i * width + j;
      row[j] = prev[j];
      if (row[j - 1] > row[j]) {
        row[j] = row[j - 1];
        steps[index] = 1;
      }
      const delay = sounds[j - 1] - flashes[i - 1];
      if (delay <= 0.025 || delay > 10) continue;
      const support =
        nearby.filter((set) => set.some((d) => Math.abs(d - delay) < 0.16))
          .length - 1;
      const score = prev[j - 1] + matchWeight + Math.min(support, maxBonus);
      if (score > row[j]) {
        row[j] = score;
        steps[index] = 2;
      }
    }
    prev = row;
  }
  const matches: Pair[] = [];
  let i = flashes.length,
    j = sounds.length;
  while (i && j) {
    const step = steps[i * width + j];
    if (step === 1) {
      j--;
      continue;
    }
    if (step === 2) matches.push({ flash: flashes[i - 1], boom: sounds[--j] });
    i--;
  }
  return matches.reverse();
}

export function align(flashes: number[], sounds: number[], end?: number) {
  const matches = new Map(
    pairEvents(flashes, sounds, end).map((pair) => [pair.flash, pair.boom]),
  );
  return flashes.map((flash) => {
    const boom = matches.get(flash);
    const uncertain =
      boom !== undefined &&
      (flashes.some(
        (f) =>
          f !== flash &&
          f < boom &&
          f > boom - 10 &&
          (matches.get(f) ?? Infinity) > flash,
      ) ||
        sounds.some((t) => t !== boom && t > flash && t < boom));
    return { flash, boom, uncertain };
  });
}

// Ignore faint codec pre-echo immediately before a much louder transient.
// Compare each 10 ms RMS window with the preceding 200 ms of sound.
export function onsets(levels: Float32Array) {
  const found: number[] = [];
  for (let i = 1; i < levels.length; i++) {
    if (levels[i] < Math.max(0.0005, (levels[i + 1] ?? 0) * 0.085)) continue;
    let sum = 0;
    for (let k = Math.max(0, i - 20); k < i; k++) sum += levels[k];
    if (
      levels[i] > (3 * sum) / Math.min(i, 20) &&
      levels[i] > levels[i - 1] * 1.3
    ) {
      found.push(i / 100);
      i += 26;
    }
  }
  return found;
}

// Positive changes within small tiles preserve distant flashes against a dark sky.
export function flashScore(
  current: Uint8ClampedArray,
  previous: Uint8ClampedArray,
) {
  const tiles = new Float32Array(16 * 12);
  for (let p = 0; p < 128 * 96; p++) {
    const n = p * 4;
    const v = Math.max(current[n], current[n + 1], current[n + 2]);
    const old = Math.max(previous[n], previous[n + 1], previous[n + 2]);
    if (v > 75 && v > old)
      tiles[(p >> 10) * 16 + ((p % 128) >> 3)] += (v - old) / 64;
  }
  const score = Math.max(...tiles);
  const index = tiles.indexOf(score);
  return {
    score,
    x: ((index % 16) + 0.5) / 16,
    y: (Math.floor(index / 16) + 0.5) / 12,
  };
}

// Sum energy, not amplitudes, so opposite-phase stereo channels cannot cancel.
export function accumulateEnergy(
  levels: Float32Array,
  timestamp: number,
  rate: number,
  channels: Float32Array[],
) {
  const weight = 100 / (rate * channels.length);
  for (const data of channels) {
    for (let i = 0; i < data.length; i++) {
      const index = Math.floor((timestamp + i / rate) * 100);
      if (index >= 0 && index < levels.length)
        levels[index] += data[i] ** 2 * weight;
    }
  }
}

// Lossless trims can expose negative-time preroll frames to a decoder.
// Use them for the brightness baseline but never report them as bursts.
export function isFlash(
  time: number,
  score: number,
  baseline: number,
  previous = -1,
) {
  return (
    time >= 0 && score > Math.max(14, baseline * 3.2) && time - previous > 0.38
  );
}
