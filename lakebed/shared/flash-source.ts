// The detector samples the whole picture at 128 × 96 regardless of orientation.
// Only a localized light source has a meaningful position in that picture.
const width = 128;
const height = 96;
type Visible = { kind: "visible"; x: number; y: number; w: number; h: number };
export type FlashSource = Visible | { kind: "diffuse" };

export function locateFlash(
  current: Uint8ClampedArray,
  previous: Uint8ClampedArray,
): FlashSource {
  const light = new Uint8Array(width * height);
  let peak = 0;
  for (let i = 0; i < light.length; i++) {
    const p = i * 4;
    const value = Math.max(current[p], current[p + 1], current[p + 2]);
    const old = Math.max(previous[p], previous[p + 1], previous[p + 2]);
    // A source must be bright AND newly lit. Ignore steady lamps and windows.
    light[i] = Math.max(0, Math.min(value, (value - old) * 2));
    peak = Math.max(peak, light[i]);
  }
  // Search all bright regions. The brightest tile alone can sit on the
  // pavement even when a smaller, distinct firework is visible above it.
  const threshold = Math.max(110, peak * 0.68);
  const queue = new Uint16Array(light.length);
  const seen = new Uint8Array(light.length);
  let best: FlashSource = { kind: "diffuse" };
  let bestScore = 0;
  for (let i = 0; i < light.length; i++) {
    if (seen[i] || light[i] < threshold) continue;
    let left = width,
      top = height,
      right = 0,
      bottom = 0;
    let sum = 0,
      sx = 0,
      sy = 0;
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
      sum += light[index];
      sx += (x + 0.5) * light[index];
      sy += (y + 0.5) * light[index];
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
    // Large washes of light, long reflections and isolated noise don't
    // identify a burst center. Do not assume the ground is at a fixed height.
    if (
      count < 3 ||
      w > width / 4 ||
      h > height / 4 ||
      Math.max(w, h) > 5 * Math.min(w, h)
    )
      continue;
    // Require a sharp falloff around the core, even on a textured surface.
    let rim = 0,
      samples = 0;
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
        if (x >= left && x <= right && y >= top && y <= bottom) continue;
        rim += light[y * width + x];
        samples++;
      }
    }
    const contrast = sum / count - rim / samples;
    const score = contrast * Math.sqrt(count);
    if (contrast > 0.42 * (sum / count) && score > bestScore) {
      bestScore = score;
      best = {
        kind: "visible",
        x: sx / sum / width,
        y: sy / sum / height,
        w: w / width,
        h: h / height,
      };
    }
  }
  return best;
}

// Map normalized sensor coordinates through object-fit: contain. A square
// in the analysis raster would become a rectangle in a portrait recording.
export function burstSquare(
  source: Visible,
  videoWidth: number,
  videoHeight: number,
  playerWidth: number,
  playerHeight: number,
) {
  const scale = Math.min(playerWidth / videoWidth, playerHeight / videoHeight);
  const w = videoWidth * scale,
    h = videoHeight * scale;
  const side = Math.min(
    w,
    h,
    120,
    Math.max(40, Math.min(w, h) * 0.24, source.w * w * 1.5, source.h * h * 1.5),
  );
  const left =
    (playerWidth - w) / 2 +
    Math.max(0, Math.min(w - side, source.x * w - side / 2));
  const top =
    (playerHeight - h) / 2 +
    Math.max(0, Math.min(h - side, source.y * h - side / 2));
  const above = top >= 32;
  return {
    left,
    top,
    side,
    above,
    labelX: Math.max(61, Math.min(playerWidth - 61, left + side / 2)),
    labelY: above ? top : top + side,
  };
}
