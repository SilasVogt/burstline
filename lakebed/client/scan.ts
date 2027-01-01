import {
  isFlash,
  accumulateEnergy,
  align,
  flashScore,
  onsets,
} from "../shared/signal";

import { audioTrack } from "./audio-track";
import { locateFlash, type FlashSource } from "../shared/flash-source";

export type Scan = Awaited<ReturnType<typeof scan>>;

// Prefer decoded samples. Try an audio-only view for large recordings and
// browsers that can decode AAC but cannot read it from a video container.
async function offline(blob: Blob, seconds: number, signal: AbortSignal) {
  try {
    const decoder = new OfflineAudioContext(1, 1, 16000);
    async function decode(bytes: ArrayBuffer) {
      signal.throwIfAborted();
      return decoder.decodeAudioData(bytes);
    }
    let audio: AudioBuffer | undefined;
    if (blob.size <= 64 * 1024 * 1024 && seconds <= 120)
      audio = await decode(await blob.arrayBuffer()).catch(() => undefined);
    if (!audio) audio = await decode(await audioTrack(blob, signal));
    signal.throwIfAborted();
    if (Math.abs(seconds - audio.duration) > 0.15) return;
    const power = new Float32Array(Math.ceil(seconds * 100));
    accumulateEnergy(
      power,
      0,
      audio.sampleRate,
      Array.from({ length: audio.numberOfChannels }, (_, i) =>
        audio.getChannelData(i),
      ),
    );
    return power;
  } catch {
    return;
  }
}

export async function scan(
  video: HTMLVideoElement,
  blob: Blob,
  signal: AbortSignal,
  progress: (value: number) => void,
  requestPlay: (retry: () => void) => void,
) {
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0 || duration > 600)
    throw Error("Choose a video up to 10 minutes long.");
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  let prev: Uint8ClampedArray | undefined;
  let baseline = 0;
  const flashes: number[] = [];
  const sources = new Map<number, FlashSource>();
  let lastTime = -1;
  function frame(t: number) {
    if (t <= lastTime || video.readyState < 2) return;
    if (t - Math.max(0, lastTime) > 0.75)
      throw Error(
        "Playback skipped part of your clip. Keep this tab open and try again with a shorter video.",
      );
    lastTime = t;
    progress(t / duration);
    ctx.drawImage(video, 0, 0, 128, 96);
    const pixels = ctx.getImageData(0, 0, 128, 96).data;
    if (prev) {
      // The display can refresh faster than the recording. Repeated frames
      // should not lower the threshold during an expanding burst.
      let i = 0;
      while (i < pixels.length && pixels[i] === prev[i]) i++;
      if (i === pixels.length) return;
      const { score } = flashScore(pixels, prev);
      if (isFlash(t, score, baseline, flashes.at(-1))) {
        flashes.push(t);
        sources.set(t, locateFlash(pixels, prev));
      }
      baseline = 0.85 * baseline + 0.15 * score;
    }
    prev = pixels;
  }
  const power = new Float32Array(Math.ceil(duration * 100));
  const audio = new AudioContext();
  let callback = 0;
  const direct = offline(blob, duration, signal);
  void audio.resume().catch(() => {});
  try {
    // Unlock audio on the initial tap. Muted playback uses the offline samples.
    const decoded = await direct;
    signal.throwIfAborted();
    if (!decoded) {
      const source = audio.createMediaElementSource(video);
      const tap = audio.createScriptProcessor(1024, 2, 1);
      source.connect(tap);
      tap.connect(audio.destination);
      tap.onaudioprocess = ({ inputBuffer: b }) => {
        if (!video.paused && !video.seeking) {
          accumulateEnergy(
            power,
            Math.max(0, video.currentTime - b.duration),
            b.sampleRate,
            [b.getChannelData(0), b.getChannelData(1)],
          );
        }
      };
    }
    video.muted = !!decoded;
    let frames = typeof video.requestVideoFrameCallback === "function";
    await new Promise<void>((resolve, reject) => {
      const cleanup = new AbortController();
      const listener = { signal: cleanup.signal };
      let needsTap = false;
      let lastProgress = performance.now(),
        lastPosition = -1;
      const watchdog = window.setInterval(() => {
        if (needsTap) return;
        // WebKit can expose frame callbacks without ever dispatching one.
        if (frames && video.currentTime - Math.max(0, lastTime) > 0.12) {
          video.cancelVideoFrameCallback(callback);
          frames = false;
          next(0);
        }
        if (video.currentTime > lastPosition) {
          lastPosition = video.currentTime;
          lastProgress = performance.now();
        } else if (performance.now() - lastProgress > 8000) {
          finish(
            Error(
              "Playback stalled. Keep this tab open or try a shorter H.264 clip.",
            ),
          );
        }
      }, 50);
      const finish = (error?: unknown) => {
        window.clearInterval(watchdog);
        cleanup.abort();
        if (frames) video.cancelVideoFrameCallback(callback);
        else cancelAnimationFrame(callback);
        if (error) reject(error);
        else resolve();
      };
      const next = (_: number, meta?: { mediaTime: number }) => {
        try {
          frame(meta?.mediaTime ?? video.currentTime);
          callback = frames
            ? video.requestVideoFrameCallback(next)
            : requestAnimationFrame(next);
        } catch (e) {
          finish(e);
        }
      };
      signal.addEventListener("abort", () => finish(signal.reason), listener);
      video.addEventListener(
        "play",
        () => {
          needsTap = false;
          lastProgress = performance.now();
        },
        listener,
      );
      video.addEventListener("ended", () => finish(), listener);
      video.addEventListener(
        "error",
        () =>
          finish(Error("Playback failed. Try an H.264 video with AAC sound.")),
        listener,
      );
      video.addEventListener(
        "pause",
        () => {
          // Some media engines dispatch pause before ended at the last frame.
          if (video.ended || duration - video.currentTime < 0.05) finish();
          else if (!signal.aborted)
            finish(
              Error(
                "Playback paused. Keep this tab open during analysis and try again.",
              ),
            );
        },
        listener,
      );
      next(0);
      if (cleanup.signal.aborted) return;
      function retry() {
        if (cleanup.signal.aborted) return;
        // Resume both APIs in the tap handler, before awaiting either promise.
        needsTap = false;
        lastProgress = performance.now();
        if (!decoded) void audio.resume().catch(() => {});
        video
          .play()
          .catch(() =>
            finish(
              Error(
                "Playback was blocked. Turn off Low Power Mode or try another clip.",
              ),
            ),
          );
      }
      if (!decoded && audio.state !== "running") {
        needsTap = true;
        requestPlay(retry);
      } else {
        video.play().catch((e) => {
          // Safari may require a fresh gesture after asynchronous audio decoding.
          if (e.name === "NotAllowedError" && !cleanup.signal.aborted) {
            needsTap = true;
            requestPlay(retry);
          } else {
            finish(
              Error("Playback failed. Try an H.264 video with AAC sound."),
            );
          }
        });
      }
    });
    signal.throwIfAborted();
    const energy = decoded ?? power;
    const levels = energy.map(Math.sqrt);
    if (!levels.some((n) => n > 0.0001))
      throw Error(
        "No sound detected. Choose the original video with its audio track.",
      );
    if (!prev || lastTime <= 0 || duration - lastTime > 0.75)
      throw Error("No video frames detected. Try opening the clip in Safari.");
    const pairs = align(flashes, onsets(levels), duration).map((pair) => ({
      ...pair,
      source: sources.get(pair.flash),
    }));
    return { duration, levels, pairs };
  } finally {
    video.pause();
    await audio.close().catch(() => {});
  }
}
