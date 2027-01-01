import {
  Input,
  BlobSource,
  ALL_FORMATS,
  AudioBufferSink,
  CanvasSink,
} from "mediabunny";
import {
  isFlash,
  flashScore,
  onsets,
  align,
  accumulateEnergy,
} from "../lakebed/shared/signal";
import { locateFlash, type FlashSource } from "../lakebed/shared/flash-source";

export async function analyze(
  file: Blob,
  update: (value: number) => void,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const input = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS,
  });
  const dispose = () => input.dispose();
  signal.addEventListener("abort", dispose);
  try {
    const video = await input.getPrimaryVideoTrack();
    let audio = await input.getPrimaryAudioTrack();
    if (!video || !audio)
      throw Error("Choose a video with a recorded audio track.");
    if ((await video.getCodec()) === "hevc") {
      const { registerHevcDecoder } = await import("@hevcjs/mediabunny-plugin");
      await registerHevcDecoder();
    }
    if (!(await audio.canDecode()))
      audio = await input.getPrimaryAudioTrack({
        filter: (track) => track.canDecode(),
      });
    if (!(await video.canDecode()) || !audio)
      throw Error(
        "This browser can’t decode the recording. Try Safari 26+ or current Chrome with H.264/AAC support.",
      );
    const duration = await input.computeDuration();
    if (!Number.isFinite(duration) || duration <= 0 || duration > 600)
      throw Error("Choose a clip up to 10 minutes long.");
    const levels = new Float32Array(Math.ceil(duration * 100));
    for await (const { buffer, timestamp } of new AudioBufferSink(
      audio,
    ).buffers()) {
      accumulateEnergy(
        levels,
        timestamp,
        buffer.sampleRate,
        Array.from({ length: buffer.numberOfChannels }, (_, index) =>
          buffer.getChannelData(index),
        ),
      );
      update((0.25 * timestamp) / duration);
    }
    for (let i = 0; i < levels.length; i++) levels[i] = Math.sqrt(levels[i]);
    const flashes: number[] = [];
    const sources = new Map<number, FlashSource>();
    let previous: Uint8ClampedArray | undefined;
    let baseline = 0;
    const sink = new CanvasSink(video, {
      width: 128,
      height: 96,
      fit: "fill",
      poolSize: 2,
    });
    for await (const { canvas, timestamp } of sink.canvases()) {
      const pixels = canvas.getContext("2d")!.getImageData(0, 0, 128, 96).data;
      if (previous) {
        const { score } = flashScore(pixels, previous);
        if (isFlash(timestamp, score, baseline, flashes.at(-1))) {
          flashes.push(timestamp);
          sources.set(timestamp, locateFlash(pixels, previous));
        }
        baseline = 0.85 * baseline + 0.15 * score;
      }
      previous = pixels;
      update(0.25 + (0.75 * timestamp) / duration);
    }
    return {
      duration,
      levels,
      pairs: align(flashes, onsets(levels), duration).map((pair) => ({
        ...pair,
        source: sources.get(pair.flash),
      })),
    };
  } finally {
    signal.removeEventListener("abort", dispose);
    dispose();
  }
}

// A browser may expose only the audio track even when software decoding worked.
export async function stillFrame(
  blob: Blob,
  time: number,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const input = new Input({
    source: new BlobSource(blob),
    formats: ALL_FORMATS,
  });
  const dispose = () => input.dispose();
  signal.addEventListener("abort", dispose);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return;
    const sink = new CanvasSink(track, {
      ...((await track.getDisplayWidth()) >= (await track.getDisplayHeight())
        ? { width: 640 }
        : { height: 640 }),
    });
    const frame = await sink.getCanvas(time);
    if (!frame) return;
    const canvas = document.createElement("canvas");
    canvas.width = frame.canvas.width;
    canvas.height = frame.canvas.height;
    canvas.getContext("2d")!.drawImage(frame.canvas, 0, 0);
    return canvas.toDataURL("image/jpeg");
  } finally {
    signal.removeEventListener("abort", dispose);
    dispose();
  }
}
