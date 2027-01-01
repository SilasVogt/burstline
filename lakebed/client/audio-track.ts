// For large, non-fragmented camera MOV/MP4 files, let the browser decode
// an audio-only view. Keep the original time tables and edit list. Read the
// movie header and AAC chunks only, never the full-resolution video stream.
const maxHeader = 12 * 1024 * 1024;
const maxAudio = 32 * 1024 * 1024;
type Box = { name: string; start: number; body: number; end: number };

function header(view: DataView, start: number, limit: number): Box {
  const size = view.getUint32(start);
  const name = String.fromCharCode(
    ...new Uint8Array(view.buffer, start + 4, 4),
  );
  const body = start + (size === 1 ? 16 : 8);
  const end =
    size === 0
      ? limit
      : start + (size === 1 ? Number(view.getBigUint64(start + 8)) : size);
  if (!Number.isSafeInteger(end) || end < body || end > limit)
    throw Error("Invalid media box");
  return { name, start, body, end };
}

function children(view: DataView, parent: Box) {
  const boxes: Box[] = [];
  for (let i = parent.body; i + 8 <= parent.end;) {
    const box = header(view, i, parent.end);
    boxes.push(box);
    if (boxes.length > 4096) throw Error("Too many boxes");
    i = box.end;
  }
  return boxes;
}

function child(view: DataView, parent: Box, name: string) {
  const found = children(view, parent).find((b) => b.name === name);
  if (!found) throw Error("Unsupported media layout");
  return found;
}

export async function audioTrack(blob: Blob, signal: AbortSignal) {
  let movie: DataView<ArrayBuffer> | undefined;
  let offset = 0;
  for (let i = 0; i < 64 && offset + 8 <= blob.size; i++) {
    signal.throwIfAborted();
    const bytes = await blob.slice(offset, offset + 16).arrayBuffer();
    const box = header(new DataView(bytes), 0, blob.size - offset);
    if (box.name === "moov") {
      if (box.end > maxHeader) throw Error("Large movie header");
      movie = new DataView(
        await blob.slice(offset, offset + box.end).arrayBuffer(),
      );
      break;
    }
    offset += box.end;
  }
  if (!movie) throw Error("Missing movie header");
  const tracks = children(movie, header(movie, 0, movie.byteLength)).filter(
    (b) => b.name === "trak",
  );
  let table: Box | undefined;
  for (const track of tracks) {
    const media = child(movie, track, "mdia");
    const handler = child(movie, media, "hdlr");
    if (!table && movie.getUint32(handler.body + 8) === 0x736f756e) {
      // soun
      const stbl = child(movie, child(movie, media, "minf"), "stbl");
      const format = child(movie, stbl, "stsd");
      if (movie.getUint32(format.body + 12) === 0x6d703461) {
        // mp4a
        table = stbl;
        continue;
      }
    }
    movie.setUint32(track.start + 4, 0x66726565); // free
  }
  if (!table) throw Error("No AAC track");
  const chunks = children(movie, table).find(
    (b) => b.name === "stco" || b.name === "co64",
  );
  if (!chunks) throw Error("Missing chunk offsets");
  const sizes = child(movie, table, "stsz");
  const runs = child(movie, table, "stsc");
  const fixed = movie.getUint32(sizes.body + 4),
    samples = movie.getUint32(sizes.body + 8);
  const count = movie.getUint32(chunks.body + 4),
    stride = chunks.name === "co64" ? 8 : 4;
  const runCount = movie.getUint32(runs.body + 4);
  if (
    !count ||
    count > 40000 ||
    !runCount ||
    runCount > count ||
    samples > 100000 ||
    chunks.body + 8 + count * stride > chunks.end ||
    runs.body + 8 + runCount * 12 > runs.end ||
    sizes.body + 12 + (fixed ? 0 : samples * 4) > sizes.end
  )
    throw Error("Invalid audio tables");
  const brand = new Uint8Array([
    0, 0, 0, 20, 102, 116, 121, 112, 77, 52, 65, 32, 0, 0, 0, 0, 105, 115, 111,
    109,
  ]);
  const mdat = new DataView(new ArrayBuffer(8));
  mdat.setUint32(4, 0x6d646174);
  let size = 0,
    sample = 0,
    run = 0;
  const data: Blob[] = [];
  for (let i = 0; i < count; i++) {
    if (
      run + 1 < runCount &&
      movie.getUint32(runs.body + 8 + (run + 1) * 12) <= i + 1
    )
      run++;
    const n = movie.getUint32(runs.body + 12 + run * 12);
    if (!n || sample + n > samples) throw Error("Invalid sample count");
    let length = 0;
    for (let k = 0; k < n; k++, sample++)
      length += fixed || movie.getUint32(sizes.body + 12 + sample * 4);
    const at = chunks.body + 8 + i * stride;
    const start =
      stride === 4 ? movie.getUint32(at) : Number(movie.getBigUint64(at));
    if (
      !Number.isSafeInteger(start) ||
      start + length > blob.size ||
      size + length > maxAudio
    )
      throw Error("Invalid audio range");
    const to = brand.byteLength + movie.byteLength + 8 + size;
    if (stride === 4) movie.setUint32(at, to);
    else movie.setBigUint64(at, BigInt(to));
    data.push(blob.slice(start, start + length));
    size += length;
  }
  if (sample !== samples) throw Error("Incomplete audio");
  signal.throwIfAborted();
  mdat.setUint32(0, 8 + size);
  return new Blob([brand, movie.buffer, mdat.buffer, ...data], {
    type: "audio/mp4",
  }).arrayBuffer();
}
