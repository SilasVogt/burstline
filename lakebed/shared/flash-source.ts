export type Visible = {
  kind: "visible";
  x: number;
  y: number;
  w: number;
  h: number;
  path?: { time: number; x: number; y: number }[];
};
export type FlashSource = Visible | { kind: "diffuse" };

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
    96,
    Math.max(34, Math.min(w, h) * 0.19, source.w * w * 1.2, source.h * h * 1.2),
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
