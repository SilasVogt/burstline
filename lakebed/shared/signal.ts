import { burstSquare, type FlashSource } from "./flash-source";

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

// Edits can leave the list out of order. Equal-time detections are stored
// strongest first, so keep the first one in front during playback.
export function burstAt(pairs: Pair[], seconds: number) {
  let index = -1;
  for (let i = 0; i < pairs.length; i++) {
    const time = pairs[i].flash;
    if (
      time <= seconds + 0.01 &&
      seconds < time + 0.85 &&
      (index === -1 || time > pairs[index].flash)
    )
      index = i;
  }
  return index;
}

type Marker = {
  index: number;
  square: ReturnType<typeof burstSquare> | null;
  compact: boolean;
};

// Give a tapped result first choice of label space, even if another flash
// occurs during the short seek forward to show the expanding sparks.
export function markers(
  pairs: Pair[],
  seconds: number,
  selected: number,
  videoWidth: number,
  videoHeight: number,
  playerWidth: number,
  playerHeight: number,
) {
  const result: Marker[] = [];
  if (!videoWidth || !videoHeight || !playerWidth || !playerHeight)
    return result;
  const age = seconds - pairs[selected]?.flash;
  const primary =
    age >= -0.01 && age <= 0.2 ? selected : burstAt(pairs, seconds);
  if (primary < 0) return result;
  const source = pairs[primary].source;
  if (source?.kind === "diffuse")
    result.push({ index: primary, square: null, compact: false });
  function add(index: number) {
    const { source, flash } = pairs[index];
    if (
      source?.kind !== "visible" ||
      flash > seconds + 0.01 ||
      seconds >= flash + 0.85
    )
      return;
    let position: { x: number; y: number } = source;
    for (const point of source.path ?? []) {
      if (point.time > seconds) break;
      position = point;
    }
    if (position.x < 0 || position.x > 1 || position.y < 0 || position.y > 1)
      return;
    const square = burstSquare(
      { ...source, x: position.x, y: position.y },
      videoWidth,
      videoHeight,
      playerWidth,
      playerHeight,
    );
    // Successive shells can reuse an origin. Keep the focused square
    // legible there, while retaining every simultaneous source.
    if (
      result.some(
        (other) =>
          other.square &&
          pairs[other.index].flash !== flash &&
          Math.hypot(
            other.square.left +
              other.square.side / 2 -
              square.left -
              square.side / 2,
            other.square.top +
              other.square.side / 2 -
              square.top -
              square.side / 2,
          ) < 10,
      )
    )
      return;
    result.push({ index, square, compact: false });
  }
  add(primary);
  for (let i = 0; i < pairs.length; i++) if (i !== primary) add(i);

  // Try the other side of a box when the label would cover a neighboring
  // burst. If two labels crowd each other, keep the secondary number only.
  const labels: { x: number; y: number }[] = [];
  for (const marker of result) {
    const box = marker.square;
    if (!box) continue;
    const clear = (y: number) =>
      y >= 14 &&
      y <= playerHeight - 14 &&
      !result.some(
        ({ square }) =>
          square &&
          square !== box &&
          Math.abs(square.left + square.side / 2 - box.labelX) <
            50 + square.side / 2 &&
          y + 14 > square.top &&
          y - 14 < square.top + square.side,
      );
    const top = box.top - 14,
      bottom = box.top + box.side + 14;
    const clearAbove = (source?.kind !== "diffuse" || top >= 56) && clear(top);
    const clearBelow = clear(bottom);
    if (clearAbove !== clearBelow) box.above = clearAbove;
    box.labelY = box.above ? box.top : box.top + box.side;
    const y = box.above ? top : bottom;
    marker.compact = labels.some(
      (other) =>
        Math.abs(other.x - box.labelX) < 100 && Math.abs(other.y - y) < 30,
    );
    labels.push({ x: box.labelX, y });
  }
  return result;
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
  // The admissible ten-second window moves only forwards. Keep its
  // columns, not a flashes × sounds table for the whole recording.
  let start = 0,
    stop = 0;
  const windows = flashes.map((flash) => {
    while (start < sounds.length && sounds[start] - flash <= 0.025) start++;
    while (stop < sounds.length && sounds[stop] - flash <= 10) stop++;
    const delays = sounds.slice(start, stop).map((t) => t - flash);
    return { start, delays, steps: new Uint8Array(delays.length) };
  });
  // For isolated bursts, one match outweighs all similarity bonuses. In a
  // barrage, filling every row can shift the entire show several seconds.
  // Penalize matches that cross many other flashes and possible booms.
  const maxBonus = 3;
  const crowded = windows.some(({ delays }) => delays.length >= 8);
  const matchWeight = crowded
    ? 6
    : maxBonus * Math.min(flashes.length, sounds.length) + 1;
  let before = 0;
  const flashesBefore = sounds.map((t) => {
    while (before < flashes.length && flashes[before] < t) before++;
    return before;
  });
  let prev = new Int32Array(1),
    offset = 0;
  for (let i = 0; i < windows.length; i++) {
    const { start, delays, steps } = windows[i];
    const row = new Int32Array(delays.length + 1);
    // Beyond the preceding window, skipping sounds carries its last score.
    const above = (j: number) => prev[Math.min(j - offset, prev.length - 1)];
    row[0] = above(start);
    const nearby = windows.slice(Math.max(0, i - 4), i + 5);
    const cursors = new Uint32Array(nearby.length);
    for (let k = 0; k < delays.length; k++) {
      const j = start + k,
        delay = delays[k];
      row[k + 1] = above(j + 1);
      if (row[k] > row[k + 1]) {
        row[k + 1] = row[k];
        steps[k] = 1;
      }
      // As the candidate delay increases, resume each neighboring search
      // from its previous lower bound.
      let support = 0;
      for (let n = 0; n < nearby.length; n++) {
        const set = nearby[n].delays;
        let c = cursors[n];
        while (c < set.length && delay - set[c] >= 0.16) c++;
        cursors[n] = c;
        if (c < set.length && Math.abs(set[c] - delay) < 0.16) support++;
      }
      const overlap = flashesBefore[j] - i - 1 + k;
      const penalty = crowded ? Math.max(0, overlap - 2) : 0;
      const score =
        above(j) + matchWeight + Math.min(support - 1, maxBonus) - penalty;
      if (score > row[k + 1]) {
        row[k + 1] = score;
        steps[k] = 2;
      }
    }
    prev = row;
    offset = start;
  }
  const matches: Pair[] = [];
  let j = sounds.length - 1;
  for (let i = windows.length - 1; i >= 0 && j >= 0; i--) {
    const { steps, start } = windows[i];
    j = Math.min(j, start + steps.length - 1);
    while (j >= start && steps[j - start] === 1) j--;
    if (j >= start && steps[j - start] === 2)
      matches.push({ flash: flashes[i], boom: sounds[j--] });
  }
  return matches.reverse();
}

export function align(flashes: number[], sounds: number[], end?: number) {
  // Matches are ordered and one-to-one. Identical timestamps still represent
  // distinct sources, and a single recorded boom can belong to only one.
  const matches = pairEvents(flashes, sounds, end);
  let next = 0;
  const booms = flashes.map((flash) =>
    matches[next]?.flash === flash ? matches[next++].boom : undefined,
  );
  let start = 0,
    sound = 0;
  return flashes.map((flash, i) => {
    const boom = booms[i];
    let uncertain = false;
    if (boom !== undefined) {
      // Both input sequences and the matched booms are chronological.
      while (start < flashes.length && flashes[start] <= boom - 10) start++;
      while (sound < sounds.length && sounds[sound] <= flash) sound++;
      uncertain = sounds[sound] < boom;
      for (
        let j = start;
        !uncertain && j < flashes.length && flashes[j] < boom;
        j++
      )
        if (j !== i && (booms[j] ?? Infinity) > flash) uncertain = true;
    }
    return { flash, boom, uncertain };
  });
}

export function matchDetections(
  detections: { flash: number; source: FlashSource }[],
  levels: Float32Array,
  duration: number,
) {
  const events = align(
    detections.map((d) => d.flash),
    onsets(levels),
    duration,
  );
  return events.map((pair, i) => ({ ...pair, source: detections[i].source }));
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
      // Two sharp attacks can be close together. Require the previous
      // impulse to have subsided before accepting a second one that early.
      const last = Math.round((found.at(-1) ?? -1) * 100);
      if (i - last < 27 && levels[i - 1] > levels[i] * 0.35) continue;
      found.push(i / 100);
      i += 13;
    }
  }
  return found;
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
