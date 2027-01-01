import { test, expect } from "bun:test";
import { Input, ALL_FORMATS, BlobSource, EncodedPacketSink } from "mediabunny";
import { audioTrack } from "../lakebed/client/audio-track";

async function aacPackets(input: Input) {
  const track = await input.getPrimaryAudioTrack();
  if (!track) throw Error("Missing audio track");
  expect(await track.getCodec()).toBe("aac");
  return Array.fromAsync(
    new EncodedPacketSink(track).packets(),
    ({ timestamp, duration, data }) => ({ timestamp, duration, data }),
  );
}

test("the large-clip reader preserves AAC packets and timing without the video", async () => {
  const blob = new Blob([
    await Bun.file(
      new URL("../public/demo.mp4", import.meta.url),
    ).arrayBuffer(),
  ]);
  const audio = await audioTrack(blob, new AbortController().signal);
  using source = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(blob),
  });
  using extracted = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(new Blob([audio])),
  });
  expect(await extracted.getPrimaryVideoTrack()).toBeNull();
  expect(await extracted.computeDuration()).toBeCloseTo(8, 1);
  expect(audio.byteLength).toBeLessThan(blob.size / 4);

  const expected = await aacPackets(source);
  const actual = await aacPackets(extracted);
  expect(expected.length).toBeGreaterThan(0);
  expect(actual).toHaveLength(expected.length);
  for (const [i, packet] of expected.entries())
    expect(actual[i]).toEqual(packet);
});
test("invalid container sizes are rejected", async () => {
  const broken = new Blob([new Uint8Array([0, 0, 0, 4, 109, 111, 111, 118])]);
  await expect(
    audioTrack(broken, new AbortController().signal),
  ).rejects.toThrow("Invalid media box");
});
