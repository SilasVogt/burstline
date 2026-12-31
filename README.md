# Burstline

A private, browser-based estimator for the line-of-sight distance from a camera to a firework. Drop in an original recording with sound or try the included synthetic clip. Select a burst to seek, correct the flash or sound time in seconds, or add a missed burst at the playhead.

## Development

Use Node 24, pnpm 10 and Bun. Run `pnpm install --frozen-lockfile`, `pnpm dev`, `pnpm check`, `bun test` and `pnpm build`. For Cloudflare Pages use the Astro preset, build command `pnpm build`, output directory `dist` and HTTPS. No backend, account keys or video uploads are needed.

## Measurement limits

Mediabunny decodes local media using WebCodecs, with a lazy software decoder for HEVC. Use Safari 26+ or another browser with AAC support for iPhone MOV files. Playback support can differ from analysis support. For unsupported codecs export H.264/AAC MP4. Clips are limited to ten minutes.

The analyzer measures positive brightness changes on a 16 × 12 grid and detects sharp increases in 10 ms audio windows. It scores possible matches in time order, favouring similar delays across nearby bursts, allowing up to ten seconds per boom. Distance in metres is delay in seconds multiplied by 331.3 + 0.606 × temperature in °C. These are estimates, including altitude. Frame rate, wind, echoes, edits, camera motion, recording sync and overlapping fireworks can all affect results. Isolated bursts work best. The sample has delays of 1.40, 0.80 and 1.90 seconds.

The artwork and sample were generated for this project. Bundled libraries and fonts retain their respective licenses.
