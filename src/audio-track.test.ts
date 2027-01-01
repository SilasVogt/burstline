import { test, expect } from "bun:test";
import { Input, ALL_FORMATS, BlobSource } from "mediabunny";
import { audioTrack } from "../lakebed/client/audio-track";

test("the large-clip reader preserves AAC packets and timing without the video", async () => {
  const blob = new Blob([
    await Bun.file(
      new URL("../public/demo.mp4", import.meta.url),
    ).arrayBuffer(),
  ]);
  const audio = await audioTrack(blob, new AbortController().signal);
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(new Blob([audio])),
  });
  try {
    expect(await input.getPrimaryVideoTrack()).toBeNull();
    expect(await (await input.getPrimaryAudioTrack())?.getCodec()).toBe("aac");
    expect(await input.computeDuration()).toBeCloseTo(8, 1);
    expect(audio.byteLength).toBeLessThan(blob.size / 4);
  } finally {
    input.dispose();
  }
});
test("invalid container sizes are rejected", async () => {
  const broken = new Blob([new Uint8Array([0, 0, 0, 4, 109, 111, 111, 118])]);
  await expect(
    audioTrack(broken, new AbortController().signal),
  ).rejects.toThrow("Invalid media box");
});
