import type { FlashSource, Visible } from "./flash-source";

const width = 128,
  height = 96,
  size = width * height;
type Detection = {
  flash: number;
  source: FlashSource;
  peak: number;
  pattern: number;
  repeats: number;
  dark?: boolean;
  returned?: number;
  reflection?: boolean;
  trails?: Map<string, { radius: number; time: number; start: Detection }>;
};
type Candidate = { source: Visible; score: number; max: number };

// Estimate the camera's translation on a sparse grid of textured points.
// Cap each point's vote so a new explosion can't drag the whole scene with it.
function translation(prev: Uint8Array, current: Uint8Array) {
  const points: number[] = [];
  for (let y = 8; y < height - 8; y += 3) {
    for (let x = 8; x < width - 8; x += 3) {
      const i = y * width + x;
      if (
        Math.abs(prev[i - 1] - prev[i + 1]) +
          Math.abs(prev[i - width] - prev[i + width]) >=
        14
      )
        points.push(i);
    }
  }
  let dx = 0,
    dy = 0,
    best = Infinity;
  if (points.length >= 12) {
    function tryMove(x: number, y: number) {
      const offset = y * width + x;
      let cost = points.length * (Math.abs(x) + Math.abs(y)) * 0.45;
      for (const i of points) {
        cost += Math.min(32, Math.abs(prev[i] - current[i + offset]));
        if (cost >= best) return;
      }
      best = cost;
      dx = x;
      dy = y;
    }
    tryMove(0, 0);
    for (let y = -6; y <= 6; y += 2)
      for (let x = -6; x <= 6; x += 2) tryMove(x, y);
    const cx = dx,
      cy = dy;
    for (let y = cy - 1; y <= cy + 1; y++)
      for (let x = cx - 1; x <= cx + 1; x++) tryMove(x, y);
  }
  return { dx, dy };
}

// A one-pixel tolerance catches subpixel shake and shimmering lamp edges.
// Never compare the newly revealed strip at the edge of a pan with black.
function nearbyPeak(peak: Float32Array, x: number, y: number) {
  if (x < 0 || y < 0 || x >= width || y >= height) return 255;
  let value = 0;
  for (
    let row = Math.max(0, y - 1);
    row <= Math.min(height - 1, y + 1);
    row++
  ) {
    for (let col = Math.max(0, x - 1); col <= Math.min(width - 1, x + 1); col++)
      value = Math.max(value, peak[row * width + col]);
  }
  return value;
}

// Sample a small mask of the core and its surroundings. A string of
// lights may start out dark and blink back on in exactly the same shape.
// A firework normally expands, changes shape or fades away.
function pattern(frame: Uint8Array, source: Visible, peak: number) {
  const pos = source.path?.at(-1) ?? source;
  const cx = Math.floor(pos.x * width),
    cy = Math.floor(pos.y * height);
  const sx = Math.max(1, Math.round((source.w * width) / 3));
  const sy = Math.max(1, Math.round((source.h * height) / 3));
  let mask = 0;
  for (let y = cy - 2 * sy; y <= cy + 2 * sy; y += sy) {
    for (let x = cx - 2 * sx; x <= cx + 2 * sx; x += sx) {
      mask <<= 1;
      if (
        x >= 0 &&
        x < width &&
        y >= 0 &&
        y < height &&
        frame[y * width + x] > peak * 0.78
      )
        mask |= 1;
    }
  }
  return mask;
}

// A second light on the same row or column might be a separate shell.
// Only reject a reflection after seeing the dimmer patch travel farther
// from the flare along that axis. Rotation metadata can turn water sideways.
function followsTrail(
  origin: Detection,
  spot: Detection,
  x: number,
  y: number,
) {
  const age = spot.flash - origin.flash;
  if (
    age <= 0 ||
    age > 0.55 ||
    spot.peak >= origin.peak * 0.97 ||
    Math.min(Math.abs(x), Math.abs(y)) > 6
  )
    return false;
  const radius = Math.hypot(x, y);
  if (radius < 8) return false;
  const axis =
    Math.abs(x) > Math.abs(y)
      ? x > 0
        ? "right"
        : "left"
      : y > 0
        ? "down"
        : "up";
  const trails = (origin.trails ??= new Map());
  const prior = trails.get(axis);
  if (
    prior &&
    spot.flash - prior.time < 0.18 &&
    radius - prior.radius <= 24 &&
    (prior.start.reflection
      ? radius >= prior.radius - 7
      : radius >= prior.radius + 3 && spot.flash > prior.time)
  ) {
    prior.start.reflection = true;
    prior.radius = Math.max(prior.radius, radius);
    prior.time = spot.flash;
    return true;
  }
  if (radius < 26 && (!prior || spot.flash - prior.time >= 0.18))
    trails.set(axis, { radius, time: spot.flash, start: spot });
  return false;
}

export class FlashDetector {
  private previous = new Uint8Array(size);
  private current = new Uint8Array(size);
  private peak = new Float32Array(size);
  private nextPeak = new Float32Array(size);
  private background = new Float32Array(size);
  private nextBackground = new Float32Array(size);
  private light = new Uint8Array(size);
  private seen = new Uint8Array(size);
  private queue = new Uint16Array(size);
  private lastTime = -Infinity;
  private detections: Detection[] = [];
  private lastCut = -Infinity;

  // Flood-fill both bright cores and dimmer clusters, without letting one
  // bright firework set the threshold for the rest of the sky.
  private regions(
    threshold: number,
    candidates: Candidate[],
    widespread: boolean,
  ) {
    const { light, seen, queue, current } = this;
    seen.fill(0);
    let reflection = false;
    for (let i = 0; i < size; i++) {
      if (seen[i] || light[i] < threshold) continue;
      let left = width,
        top = height,
        right = 0,
        bottom = 0;
      let sum = 0,
        sx = 0,
        sy = 0,
        max = 0;
      let count = 1;
      seen[i] = 1;
      queue[0] = i;
      for (let k = 0; k < count; k++) {
        const index = queue[k],
          x = index % width,
          y = Math.floor(index / width);
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        const value = current[index];
        sum += value;
        max = Math.max(max, value);
        sx += (x + 0.5) * value;
        sy += (y + 0.5) * value;
        for (
          let row = Math.max(0, y - 1);
          row <= Math.min(height - 1, y + 1);
          row++
        ) {
          for (
            let col = Math.max(0, x - 1);
            col <= Math.min(width - 1, x + 1);
            col++
          ) {
            const n = row * width + col;
            if (!seen[n] && light[n] >= threshold) {
              seen[n] = 1;
              queue[count++] = n;
            }
          }
        }
      }
      const w = right - left + 1,
        h = bottom - top + 1;
      if (
        w > width / 4 ||
        h > height / 4 ||
        Math.max(w, h) > 5 * Math.min(w, h)
      ) {
        if (count >= 72) reflection = true;
        continue;
      }
      if (count < 3 || max < (widespread ? 190 : 113)) continue;
      // Use the actual surroundings, not just the pixels that got brighter.
      // Windows, snow and smoke can all reflect the same off-screen flash.
      let rim = 0,
        samples = 0,
        bright = 0,
        persistent = 0;
      for (
        let y = Math.max(0, top - 4);
        y <= Math.min(height - 1, bottom + 4);
        y++
      ) {
        for (
          let x = Math.max(0, left - 4);
          x <= Math.min(width - 1, right + 4);
          x++
        ) {
          if (
            x >= left - 1 &&
            x <= right + 1 &&
            y >= top - 1 &&
            y <= bottom + 1 &&
            this.background[y * width + x] > 107
          )
            persistent++;
          if (x >= left && x <= right && y >= top && y <= bottom) continue;
          const value = current[y * width + x];
          rim += value;
          if (value > max - 58) bright++;
          samples++;
        }
      }
      const contrast = sum / count - rim / samples;
      const score = contrast * Math.sqrt(count);
      if (
        persistent < 3 &&
        bright < samples * 0.09 &&
        (contrast > 0.42 * (sum / count) ||
          (max >= 225 && max - rim / samples > 95)) &&
        score >= 137
      ) {
        candidates.push({
          score,
          max,
          source: {
            kind: "visible",
            x: sx / sum / width,
            y: sy / sum / height,
            w: w / width,
            h: h / height,
          },
        });
      }
    }
    return reflection;
  }

  add(time: number, pixels: Uint8ClampedArray) {
    if (time <= this.lastTime) return;
    const { previous, current, peak, nextPeak, light } = this;
    for (let i = 0; i < size; i++) {
      const p = i * 4;
      // Retain the color of small sparks, but separate a white-hot core
      // from its saturated, single-color glow.
      const r = pixels[p],
        g = pixels[p + 1],
        b = pixels[p + 2];
      current[i] = (3 * Math.max(r, g, b) + r + g + b) / 6;
    }
    const dt = time - this.lastTime;
    this.lastTime = time;
    if (!Number.isFinite(dt) || time < 0) {
      peak.set(current);
      this.background.set(current);
      previous.set(current);
      return;
    }
    const { dx, dy } = translation(previous, current);
    let lit = 0,
      lights = 0,
      lost = 0;
    for (let i = 0; i < size; i++) {
      const x = (i % width) - dx,
        y = Math.floor(i / width) - dy;
      const prior =
        x >= 0 && x < width && y >= 0 && y < height ? y * width + x : -1;
      const old = prior < 0 ? current[i] : peak[prior];
      const bg = prior < 0 ? current[i] : this.background[prior];
      this.nextBackground[i] = bg + (current[i] - bg) * Math.min(0.2, dt * 1.2);
      // Keep recently lit pixels through brief flicker. Reproject the history
      // itself without dilation, or a stationary lamp would grow every frame.
      nextPeak[i] = Math.max(
        current[i] - Math.min(32, Math.max(0, current[i] - old) * 0.75),
        old - dt * (current[i] < 48 ? 210 : 110),
      );
      light[i] = 0;
      if (prior >= 0 && bg > 82 && previous[prior] > 105) {
        lights++;
        if (current[i] < 48) lost++;
      }
      if (current[i] < 72 || current[i] - old < 26) continue;
      const rise = current[i] - nearbyPeak(peak, x, y);
      if (rise < Math.max(26, current[i] * 0.32)) continue;
      light[i] = Math.min(current[i], rise * 2.8);
      lit++;
    }
    [this.background, this.nextBackground] = [
      this.nextBackground,
      this.background,
    ];
    this.peak = nextPeak;
    this.nextPeak = peak;
    const candidates: Candidate[] = [];
    let diffuse = false;
    // When many established lights vanish and new ones enter together,
    // a fast pan or cut outran the motion search.
    const sceneChange =
      lost > 16 && lost > lights * 0.35 && lit > Math.max(96, lights * 0.34);
    if (sceneChange) this.lastCut = time;
    if (lit >= 3 && time - this.lastCut > 0.15) {
      this.regions(172, candidates, lit > 240);
      diffuse = this.regions(72, candidates, lit > 240) || lit > size * 0.05;
    }
    this.previous = current;
    this.current = previous;
    const recent: Detection[] = [];
    for (let i = this.detections.length - 1; i >= 0; i--) {
      const detection = this.detections[i];
      const { flash, source, peak } = detection;
      if (time - flash > 0.85) break;
      if (source.kind !== "visible") continue;
      const pos = source.path?.at(-1) ?? source;
      if (dx || dy) {
        (source.path ??= []).push({
          time,
          x: pos.x + dx / width,
          y: pos.y + dy / height,
        });
      }
      const mask = pattern(current, source, peak);
      if (mask === 0) detection.dark = true;
      else if (detection.dark && mask === detection.pattern) {
        detection.dark = false;
        detection.returned = time;
        detection.repeats++;
      }
      if (time - flash < 0.72 && !detection.reflection) recent.push(detection);
    }
    // Suppress expanding sparks locally, including the second threshold pass.
    // Other areas of the frame remain eligible even at the exact same time.
    candidates.sort((a, b) => b.score - a.score);
    let added = 0;
    for (const { source, max: candidatePeak } of candidates) {
      // Discount tiny specks entering along the leading edge of a pan.
      if (
        ((dx < 0 && source.x * width > width + dx - 5) ||
          (dx > 0 && source.x * width < dx + 5)) &&
        source.w * source.h * size < 16
      )
        continue;
      const spot: Detection = {
        flash: time,
        source,
        peak: candidatePeak,
        pattern: pattern(current, source, candidatePeak),
        repeats: 0,
      };
      let grouped = false;
      for (const other of recent) {
        if (other.source.kind !== "visible") continue;
        const age = time - other.flash;
        const pos = other.source.path?.at(-1) ?? other.source;
        const x = (source.x - pos.x) * width,
          y = (source.y - pos.y) * height;
        if (followsTrail(other, spot, x, y)) grouped = true;
        const radius = Math.hypot(x, y);
        // A fresh rise after the center went dark can be a new shell
        // from the same launch site. Keep grouping the outer sparks.
        const relit =
          age >= 0.3 && radius < 6 && (other.dark || other.returned === time);
        if (!relit && radius < (age === 0 ? 10 : Math.min(19, 12 + 25 * age)))
          grouped = true;
      }
      if (grouped) continue;
      const last = this.detections.at(-1);
      if (last?.source.kind === "diffuse" && time - last.flash < 0.1)
        this.detections.pop();
      this.detections.push(spot);
      recent.push(spot);
      if (++added === 6) break;
    }
    if (diffuse && time - (this.detections.at(-1)?.flash ?? -Infinity) > 0.38)
      this.detections.push({
        flash: time,
        source: { kind: "diffuse" },
        peak: 0,
        pattern: 0,
        repeats: 0,
      });
    // The alignment table and interactive editor both grow with the number
    // of detections. Do not exhaust mobile memory on strobing footage.
    if (this.detections.length > 2400)
      throw Error(
        "Choose a shorter clip. This one has more than 2,400 possible bursts.",
      );
  }

  results() {
    return this.detections
      .filter((d) => !d.reflection && d.repeats < 2)
      .map(({ flash, source, peak }) => ({ flash, source, peak }));
  }
}
