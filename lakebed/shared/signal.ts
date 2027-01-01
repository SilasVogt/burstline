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
  // No boom can cross a gap longer than the matching window. Give each
  // group its own timing evidence, but only the recording can cut it short.
  const result: Pair[] = [];
  let first = 0,
    sound = 0;
  for (let i = 0; i < flashes.length; i++) {
    if (i + 1 < flashes.length && flashes[i + 1] - flashes[i] <= 10) continue;
    while (sound < sounds.length && sounds[sound] - flashes[first] <= 0.025)
      sound++;
    const start = sound;
    while (sound < sounds.length && sounds[sound] - flashes[i] <= 10) sound++;
    if (sound > start) {
      result.push(
        ...pairGroup(
          flashes.slice(first, i + 1),
          sounds.slice(start, sound),
          end,
        ),
      );
    }
    first = i + 1;
  }
  return result;
}

// Allow 150 ms of spread in either direction, plus half an audio bin
// because the candidate centres are spaced 10 ms apart.
const tolerance = 0.155 + 1e-9;

function barrageDelay(flashes: number[], sounds: number[], end: number) {
  // For ordered arrival times the viable intervals are ordered. Taking the first
  // available boom maximizes the number of one-to-one pairs in linear time.
  function coverage(delay: number, slope = 0) {
    let j = 0,
      count = 0,
      clipped = 0,
      error = 0;
    for (const flash of flashes) {
      const expected = flash + delay + (flash - flashes[0]) * slope;
      while (
        j < sounds.length &&
        (sounds[j] - flash <= 0.025 || sounds[j] < expected - tolerance)
      )
        j++;
      if (
        j < sounds.length &&
        sounds[j] - flash <= 10 &&
        sounds[j] <= expected + tolerance
      ) {
        count++;
        error += Math.round(Math.abs(sounds[j++] - expected) * 1000);
      } else if (expected - tolerance > end) {
        // A missing boom is explained by clipping only if its entire
        // plausible arrival interval falls outside the recording.
        clipped++;
      }
    }
    const missed = flashes.length - clipped + sounds.length - 2 * count;
    return { missed, count, error };
  }

  // Both unexplained sounds and missing booms count. On a tie prefer
  // more actual observations, then a tighter fit, then a shorter delay.
  let best = 0,
    firstFit = 0,
    lastFit = 0;
  let fewest = Infinity,
    most = 0,
    leastError = Infinity;
  for (let tick = 3; tick <= 1000; tick++) {
    const delay = tick / 100;
    const { missed, count, error } = coverage(delay);
    if (missed < fewest || (missed === fewest && count > most)) {
      fewest = missed;
      most = count;
      firstFit = delay;
      leastError = Infinity;
    }
    if (missed !== fewest || count !== most) continue;
    lastFit = delay;
    if (error < leastError) {
      best = delay;
      leastError = error;
    }
  }
  // A missing boom or stray sound can be at either end as well as inside
  // a volley. Fit the plausible endpoints, then score against both full
  // streams so omitting an endpoint never gives a trend free credit.
  const f = flashes.length - 1,
    s = sounds.length - 1;
  if (fewest > 1 && Math.abs(f - s) <= 1) {
    const endpoints = [[0, 0, f, s]];
    if (f > s) endpoints.push([1, 0, f, s], [0, 0, f - 1, s]);
    if (s > f) endpoints.push([0, 1, f, s], [0, 0, f, s - 1]);
    const trends = [];
    for (const [startFlash, startSound, endFlash, endSound] of endpoints) {
      const start = flashes[startFlash];
      const span = flashes[endFlash] - start;
      if (span <= 0) continue;
      const first = sounds[startSound] - start;
      const last = sounds[endSound] - flashes[endFlash];
      const slope = (last - first) / span;
      const at = (t: number) => first + (t - start) * slope;
      const fit = coverage(at(flashes[0]), slope);
      if (fit.count !== Math.min(flashes.length, sounds.length)) continue;
      // Avoid choosing an entirely different alignment on the strength
      // of timing differences smaller than a typical 30 fps video frame.
      const error = Math.max(0, fit.error / fit.count - 1000 / 30);
      trends.push({ at, missed: fit.missed, error });
    }
    // At a regular cadence two different alignments can fit equally well.
    // Prefer the shorter delay on a tie, and flag every trend for review.
    const middle = (flashes[0] + flashes[f]) / 2;
    trends.sort(
      (a, b) =>
        a.missed - b.missed || a.error - b.error || a.at(middle) - b.at(middle),
    );
    if (trends.length) return { at: trends[0].at, ambiguous: true };
  }
  // Require more than two thirds of the observable events to agree. Two
  // disjoint bands with equal coverage can indicate a one-burst shift.
  if (most >= 3 && most > fewest)
    return { at: () => best, ambiguous: lastFit - firstFit > 2 * tolerance };
}

function alternatingPrefix(flashes: number[], sounds: number[]) {
  for (let i = 0; i < Math.min(flashes.length, sounds.length); i++) {
    const delay = sounds[i] - flashes[i];
    if (
      delay <= 0.025 ||
      delay > 10 ||
      sounds[i] >= (flashes[i + 1] ?? Infinity)
    )
      return false;
  }
  return true;
}

function isolatedPairs(flashes: number[], sounds: number[], end: number) {
  const shared = sharedDelayPairs(flashes, sounds, end);
  // At a steady cadence even a one-burst shift can look like a shared delay.
  // Compare the alternating prefix too: the clip may end before the last boom.
  if (alternatingPrefix(flashes, sounds)) {
    const prefix = flashes.slice(0, sounds.length);
    const delays = prefix.map((flash, i) => sounds[i] - flash);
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
}

function pairGroup(flashes: number[], sounds: number[], end: number) {
  // If every boom precedes the next flash, keep the stricter clipping
  // and echo checks even in a long sequence with a regular cadence.
  if (flashes.length === sounds.length && alternatingPrefix(flashes, sounds)) {
    const isolated = isolatedPairs(flashes, sounds, end);
    if (isolated) return isolated;
  }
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
  const crowded = windows.some(({ delays }) => delays.length >= 8);
  // A long sequence can have strong timing evidence even at a slower cadence.
  const target =
    crowded || flashes.length >= 8
      ? barrageDelay(flashes, sounds, end)
      : undefined;
  if (!crowded && !target) {
    const isolated = isolatedPairs(flashes, sounds, end);
    if (isolated) return isolated;
  }
  // First preserve the most pairs near a well-supported delay, then the
  // most matches overall. Each priority outweighs all lower-level bonuses.
  // A long delay costs nothing just because other events came between.
  const limit = Math.min(flashes.length, sounds.length);
  const maxBonus = target === undefined ? 3 : Math.round(tolerance * 1000);
  const matchWeight = maxBonus * limit + 1;
  const targetWeight = (matchWeight + maxBonus) * limit + 1;
  let prev = new Float64Array(1),
    offset = 0;
  for (let i = 0; i < windows.length; i++) {
    const { start, delays, steps } = windows[i];
    const expected = target?.at(flashes[i]);
    const row = new Float64Array(delays.length + 1);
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
      let bonus = Math.min(support - 1, 3);
      if (expected !== undefined && Math.abs(delay - expected) <= tolerance) {
        bonus =
          targetWeight +
          maxBonus -
          Math.round(Math.abs(delay - expected) * 1000);
      }
      const score = above(j) + matchWeight + bonus;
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
    if (j >= start && steps[j - start] === 2) {
      const pair: Pair = { flash: flashes[i], boom: sounds[j] };
      // An unused onset before the next match could be the actual boom.
      const competing =
        sounds[j + 1] < (matches.at(-1)?.boom ?? Infinity) &&
        sounds[j + 1] - flashes[i] <= 10;
      const weak = target
        ? target.ambiguous ||
          Math.abs(sounds[j] - flashes[i] - target.at(flashes[i])) > tolerance
        : crowded;
      if (weak || competing) pair.uncertain = true;
      matches.push(pair);
      j--;
    }
  }
  return matches.reverse();
}

export function align(flashes: number[], sounds: number[], end?: number) {
  // Matches are ordered and one-to-one. Identical timestamps still represent
  // distinct sources, and a single recorded boom can belong to only one.
  const matches = pairEvents(flashes, sounds, end);
  let next = 0;
  const pairs = flashes.map((flash) =>
    matches[next]?.flash === flash ? matches[next++] : undefined,
  );
  let start = 0,
    sound = 0;
  return flashes.map((flash, i) => {
    const boom = pairs[i]?.boom;
    let uncertain = pairs[i]?.uncertain ?? false;
    if (boom !== undefined) {
      // Both input sequences and the matched booms are chronological.
      while (start < flashes.length && flashes[start] <= boom - 10) start++;
      while (sound < sounds.length && sounds[sound] <= flash) sound++;
      uncertain ||= sounds[sound] < boom;
      for (
        let j = start;
        !uncertain && j < flashes.length && flashes[j] < boom;
        j++
      )
        if (j !== i && (pairs[j]?.boom ?? Infinity) > flash) uncertain = true;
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
