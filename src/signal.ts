export type Pair = { flash: number; boom: number; x?: number; y?: number };
export const metres = (pair: Pair, temp: number) =>
  Math.round((pair.boom - pair.flash) * (331.3 + 0.606 * temp));

export function pairEvents(flashes: number[], sounds: number[]) {
  const result: Pair[] = [];
  let j = 0;
  for (const flash of flashes) {
    while (j < sounds.length && sounds[j] <= flash + 0.025) j++;
    if (j < sounds.length && sounds[j] - flash <= 10)
      result.push({ flash, boom: sounds[j++] });
  }
  return result;
}

// Compare each 10 ms RMS window with the preceding 200 ms of sound.
export function onsets(levels: Float32Array) {
  const found: number[] = [];
  let peak = 0;
  for (const v of levels) peak = Math.max(v, peak);
  for (let i = 1; i < levels.length; i++) {
    if (levels[i] < Math.max(0.0005, peak * 0.085)) continue;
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
