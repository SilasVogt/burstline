# Burstline

[Open Burstline on Lakebed](https://burstline.lakebed.app)

Estimate how far each firework was from the camera. Burstline locates flashes in your video, looks for the corresponding booms, and labels the bursts during playback. Your recording and measurements stay in the browser. Only the optional sample clip is fetched from GitHub.

## Try it on a phone

1. Open the link in Safari on iPhone, or a current browser on another device.
2. Tap **Choose video** and pick an original recording with sound from Photos or Files. Or tap **Try a sample video** for an eight-second test.
3. Tap **Analyze video**. Keep the tab visible while the clip plays through.
4. Tap a burst to see it in the video. Scrub the waveform, replay a burst, or use **Edit timing** to correct its flash and sound. Leave the sound blank to clear a bad match. You can also add a missed burst at the playhead.

Numbered squares mark the likely sources of bursts. Several can appear at once. Tap a result to bring its label to the front. If the ground, clouds or smoke light up without a clear source, **Possibly off-screen** appears instead. The flash can still be timed against a boom. The boxes follow small camera movements briefly. Fast pans and zooms can throw them off. Editing the flash time clears its original location.

The sample has delays of 1.40, 0.80 and 1.90 seconds. At 20 °C expect about 481 m, 275 m and 652 m. Frame timing varies by device. Use the settings button to change the temperature or switch to feet.

## Recording and measurement limits

Use normal-speed clips up to ten minutes long. Start before the first flash and record through the last boom. MOV, MP4 and WebM support depends on the codecs available to the browser. For iPhone HEVC video try Safari. If playback fails, export an H.264 MP4 with AAC audio. Short clips with separate bursts work best on phones.

The analyzer tracks separate clusters of newly lit pixels in a 128 × 96 image. It remembers persistent lights, compensates for camera shake and groups expanding sparks near each flash. To keep memory use bounded on phones, it asks for a shorter clip if it finds more than 2,400 candidates.

The results list opens with up to 60 entries. Use **Show more bursts** to see the next group.

The audio detector looks for sharp changes in 10 ms windows. Burstline pairs flashes and sounds in time order, looks for consistent delays and allows up to ten seconds per boom. It analyzes groups separated by more than ten seconds independently. In busy scenes it looks for a delay that explains as many flashes and sounds as possible, allowing for missing booms and stray sounds. Each recorded boom is used at most once in the automatic results. Sound alone cannot tell which of two simultaneous bursts went with which boom. Distance in metres is the delay in seconds multiplied by `331.3 + 0.606 × temperature in °C`. This is the straight-line distance to the burst, including its height.

The analyzer looks for a compact bright region with a sharp falloff around it. Small reflections and blinking lights can resemble a burst, and a close or obscured firework can look like indirect light. Overlapping bursts, echoes, edits, frame rate, camera movement, wind and recording sync can all affect results. **Check** flags some ambiguous matches. Even an unflagged estimate can be wrong.

## Development

The deployed app lives in [lakebed](lakebed/). Use Node 24 and run these commands from that directory.

```sh
npx lakebed check
npx lakebed dev --host 127.0.0.1
```

The Lakebed client uses Preact, native video playback and Web Audio. It can read just the AAC track from large, non-fragmented MOV and MP4 files. There are no server data operations, uploads or credentials required to run it. See [the capsule README](lakebed/README.md) for deployment.

The repository also includes a local Astro player for desktops that need software HEVC decoding. It uses Mediabunny and shares [the signal analysis](lakebed/shared/signal.ts) with the Lakebed app. To run the tests and optional desktop player, use pnpm 10 and Bun at the repository root.

```sh
pnpm install --frozen-lockfile
bun test
pnpm check
pnpm build
pnpm dev
```

## License

[MIT](LICENSE). The artwork and synthetic sample were generated for this project. Bundled libraries and fonts retain their respective licenses.
