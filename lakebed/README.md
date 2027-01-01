# Burstline on Lakebed

[Open the live app](https://burstline.lakebed.app) or use Node 24 and run `npx lakebed check` and `npx lakebed dev --host 127.0.0.1` from this directory. The capsule uses the built-in Preact and Tailwind support. No application dependencies or server credentials are needed.

Run `npx lakebed build` to check the bundle. To publish your own copy, run `npx lakebed deploy` and follow the CLI instructions to claim it. The CLI writes your deployment ID to a local `lakebed.json`. Keep that file for future updates. The public Lakebed service is in alpha.

The browser decodes local media. No video or measurements are stored on the server. The optional sample is a public synthetic MP4 from the Burstline repository.

The flash detector lives in `shared/detector.ts`. Audio analysis and matching live in `shared/signal.ts`. Run `bun test` from the repository root after installing the root development dependencies.
