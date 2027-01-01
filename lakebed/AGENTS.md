# Lakebed app instructions

Treat this capsule directory as the whole app. Use Lakebed's built-in APIs and CLI.

## Limits to check first

- The public alpha is not production-ready.
- Lakebed is free-only. Claiming does not raise limits. Read https://docs.lakebed.dev/limits/ before sizing an app.
- Do not write to the database on a timer in the client, such as an "I am online" heartbeat. It uses up the daily mutation limit.
- For supported platforms, SDK compatibility, persistence, and support routes, read https://docs.lakebed.dev/support/.
- App code cannot use arbitrary npm packages or Node built-ins. Do not install app dependencies.
- Database fields support `string()`, `boolean()`, `number()`, `id(...)`, and `userId()`. Chain `.optional()` or `.default(value)` on any field.
- Local database data and uploaded files reset when the dev server restarts.
- Hosted server secrets and outbound server-side `fetch` require a claimed deploy.
- Unclaimed deploys expire. Use the expiry printed by the CLI. Claimed deploys do not expire.

## App structure and APIs

- `server/index.ts` exports the default `capsule()` definition. Put server code in `server/`. Import from `lakebed/server` or relative server and shared files. Server code cannot use `while`, `for (;;)`, `globalThis`, timers, or `import()`.
- `client/index.tsx` exports `App`. Put client code in `client/`. Import from `lakebed/client`, `preact`, `preact/hooks`, `preact/jsx-runtime`, `preact/jsx-dev-runtime`, or relative client and shared files.
- Keep `shared/` pure TypeScript. Do not import DOM APIs, Node built-ins, env values, or Lakebed runtimes there.
- In client code, use `import type app from "../server/index"` and `createClient<typeof app>()` for typed queries, mutations, and actions. Query hooks return `undefined` until the first result arrives.
- Handle loading and empty separately. Query results usually arrive in a few milliseconds. While a query is `undefined`, render nothing for that section. When data arrives, render it inside `<div className="transition-opacity duration-200 starting:opacity-0">` so it fades in when it appears. Put that wrapper only in the loaded branch. An empty array means no data: say what is missing and how to add it. Do not use `?? []` before rendering a list, because it shows the empty state while data loads. Do not show "Loading..." text, spinners, or skeleton rows. The starter `client/index.tsx` shows the pattern.
- A new row can show before the server answers, with a temporary `id`. If people can type in a row right after they add it, `key={row.id}` loses that text when the real `id` arrives. The server of `lakebed dev` answers in a few milliseconds, so a local test can miss this. Pass `crypto.randomUUID()` to the insert mutation, store it in an optional `clientKey` field, return the inserted row, and render with `key={row.clientKey ?? row.id}`.
- After a successful write, reset the form only if the raw input still matches the submitted draft. If a write fails, keep the current input and show the error next to the form.
- Database calls are async. Await or return every database operation. Declare indexes with `.index(name, fields)` and query with `withIndex`. Use `by_creation` for unfiltered creation-order queries. Do not use legacy `where`, `orderBy`, `limit`, or `all`.
- Every row has `id`, `createdAt`, and `updatedAt`. Lakebed sets them. The two times are UTC ISO strings, not numbers. Use `Date.parse(row.createdAt)` for math. To query recent rows, pass the time as an argument: `withIndex("by_creation", (q) => q.gt("createdAt", since)).order("desc").take(100)`. Make `since` in the client with `new Date(ms).toISOString()` and keep it in state. Do not call `Date.now()` in the query, because it then runs again after every write in the app. A query runs again when its rows change, not when time passes. To hide rows as they get old, filter them in the client and render again on a timer.
- Queries and actions cannot write to the database. Use mutations or endpoints for writes. Filter user-owned data by the caller's `userId` and check ownership again before updates or deletes.
- Guests get protected browser sessions without setup. Use `ctx.auth` on the server and `useAuth()` on the client. A user ID is not a credential. Do not invent guest IDs or check their prefixes.
- Use `ctx.auth.requireIdentity()` for data that belongs to a guest or signed-in user. Use `ctx.auth.requireSignedIn()` for account-only operations. `isGuest` and `isSignedIn` are separate checks. Neither is true without a session.
- Set `auth: { requireSignIn: true }` in `capsule()` to block all app data operations until sign-in. Client UI checks alone do not protect data. On the client, gate data components on `canAccessApp()` from `lakebed/client`.
- If `auth.error` blocks access, show `retryAuth()` and Google sign-in. Retry cannot renew an expired or revoked token for a pending guest upgrade. Keep data components unmounted until auth recovers.
- Declare Lakebed user fields with `userId()` from `lakebed/server`, never `string()`. When a guest signs in, declared `userId()` fields follow them to their account. `userId()` does not grant access. Keep owner filters and ownership checks. Make shared data intentional with a shared query, not a fake global user.
- Use `auth.onGuestUpgrade` only for app-specific merge rules. It runs before automatic reference transfer in the same transaction. Plain strings, profile text, and external data do not transfer automatically.
- Add Google sign-in with `SignInWithGoogle` or `signInWithGoogle()` from `lakebed/client`. For custom endpoints, send the identity token from `getIdentity().token` in the `X-Lakebed-Token` header. `Authorization` belongs to the app. Same-origin guest cookies work without that header.
- Read server secrets through `ctx.env`, with values in `.env.lakebed.server`. They are not available at build time. Never put secrets in client or shared code. After the deploy is claimed, deploy sync replaces hosted env when `.env.lakebed.server` is present (an empty file clears hosted env) and preserves hosted env when the file is missing (older CLIs cleared hosted env when the file was missing). A file with only some of the keys deletes the other hosted keys, and you cannot get their values back. Before you create or change this file for a claimed app, run `npx lakebed inspect <deploy-id>` and read the `Server env` line. Put every one of those keys in the file. Ask the user for each value that you do not have. If the line says `unknown` or is missing, ask the user which keys the app needs.
- Use complete Tailwind class names in JSX. Lakebed compiles CSS automatically from client files and their imports. Use inline styles for values loaded at runtime. Do not add CSS files, CSS modules, PostCSS, or a separate Tailwind build step.
- Use the router from `lakebed/client` for pages. There is no file-based routing. Use `endpoint({ method, path }, handler)` from `lakebed/server` for webhooks and external HTTP clients. Request helpers include `headers.get(name)`, `query`, `json()`, `text()`, and `bytes()`. Endpoint paths use the router syntax: `/api/items/:id` gives `req.params.id`, and `/files/*` gives `req.params["*"]`. Return `json()`, `text()`, `empty()`, or `redirect()` from `lakebed/server`, or a standard `Response`. A `GET` endpoint wins over a page with the same URL when the browser loads it, so put endpoints under a prefix such as `/api/`.
- To let browser agents use the app, pass `{ tool: { description, args } }` as the second argument to `query`, `mutation`, or `action`. Build `args` from `string()`, `number()`, `boolean()`, and `id(...)`. The handler then takes one object, and client code calls it with that object. Write descriptions for an agent. See https://docs.lakebed.dev/agent-tools/.
- Static capsule assets are limited to the favicon. Use `favicon.svg`, `favicon.ico`, or the `favicon` option in `capsule()`. Use `client.storage` for user uploads.

## External data and dashboards

Use global `fetch(url, options)` inside a handler, not `ctx.fetch`. Queries, mutations, actions, and endpoints can fetch locally and on claimed deploys. A mutation or writable endpoint can fetch external data and write rows in the same call. Data does not need to pass through the browser. Fetch shares the handler time budget and can hold up other writes, so ingest one small batch per call. The budget is 5 seconds, and only an action can wait longer: 60 seconds in total. Use an action for a slow service, such as an AI API, and show that it still runs.

A `fetch` or `Response` body can be a string, bytes, or `URLSearchParams`. Set `Content-Type: application/json` when you send JSON. Server code has no `Buffer`, `FormData`, `Request`, or streams. Use `btoa()` for Basic auth and `URLSearchParams` for form fields.

To call the tools of an MCP server, use `mcp(url, { headers })` from `lakebed/server` in an action. `list()` gives the tools, and `call(name, args)` runs one. See [call MCP servers](https://docs.lakebed.dev/capsule-api/index.md#call-mcp-servers).

Lakebed has no built-in scheduler or durable continuation queue yet. For periodic ingest, use an external scheduler to call a protected `POST` endpoint. Return a cursor for the caller to advance across separate requests. Keep `auth.requireSignIn` off for public reads and check an app secret in the ingest endpoint. CLI deploy tokens do not authenticate app endpoint callers.

Database read budgets apply to the whole handler. A loop over `paginate()` does not bypass them. For totals larger than one handler can read, maintain summary rows during ingest. Store timestamps with `number()` as epoch milliseconds. See the [handler capability table](https://docs.lakebed.dev/capsule-api/index.md#handler-capabilities), [dashboard ingest example](https://docs.lakebed.dev/database/index.md#dashboard-counts), and [resource limits](https://docs.lakebed.dev/limits/index.md) before planning a backfill.

## Run and verify

Run commands from this capsule directory with `npx lakebed`. Use only the flags that `npx lakebed help` lists for the command. Any other flag stops the command with exit code 1 or does nothing.

Start dev in a terminal session that can stay open:

```sh
npx lakebed dev
```

Keep that process running. Edit the starter to build the requested app, then test its behavior at the URL printed by dev. Use another terminal to inspect logs and data:

```sh
npx lakebed logs --port 3000
npx lakebed db dump --port 3000
```

Use the dev server's port if it differs from 3000. When something fails, read `logs` first. It shows `ctx.log` and `console` output, and each server handler that threw, with its name and message. When your own code threw the error, it also shows the file and line. Fix compile errors and runtime errors before deploying.

Before each deploy, check the types:

```sh
npx lakebed check
```

`dev` and `build` do not find a wrong query name, a wrong argument, or a field that is not in the schema. This command does, and prints the file and line. Fix each error. In event handlers, read `event.currentTarget`, not `event.target`. If an error is about code that works, such as a row field that is `unknown`, see https://docs.lakebed.dev/reference/#check-before-a-deploy.

When the app stores private data, test it as two users:

1. Open `http://localhost:3000/?lakebed_user=alice` in one tab and `http://localhost:3000/?lakebed_user=bob` in a second tab. Each tab is a signed-in test account, without Google.
2. Add data in each tab. Check that each user sees only their own rows.

Do not remove `requireSignIn` or an access check for a test. `npx lakebed auth as alice --signed-in` sets the account for the CLI, and for every new tab after you restart dev. For named guests, use `?lakebed_guest=<name>`. Test users work only in local dev.

## Deploy and verify

After local checks pass, deploy from another terminal:

```sh
npx lakebed deploy
```

If the CLI requires a claim for server secrets or outbound fetch, follow its claim instructions and deploy again. A claim-required preview is not a working app.

Open the returned URL and test the requested behavior. Inspect the deployed app from this capsule directory, using its returned ID or URL:

```sh
npx lakebed inspect <deploy-id-or-url>
npx lakebed logs <deploy-id-or-url>
```

Handler errors are in the hosted `logs` too. A browser gets less detail. Hosted inspection is private by default. The CLI uses saved credentials. Report the working URL, the checks you ran, and the expiry if the deploy is unclaimed. Default app URLs use `lakebed.app` subdomains.

## Read when needed

- For server and client API details, read the [capsule API](https://docs.lakebed.dev/capsule-api/index.md).
- For indexes and queries, read the [database guide](https://docs.lakebed.dev/database/index.md).
- For Google sign-in and identity, read the [auth guide](https://docs.lakebed.dev/auth/index.md).
- For user uploads, read the [storage guide](https://docs.lakebed.dev/storage/index.md).
- For claiming, domains, and other CLI commands, read the [reference](https://docs.lakebed.dev/reference/index.md).
- For an older capsule using synchronous database calls, read the [migration guide](https://docs.lakebed.dev/database-migration/index.md).
- For anything else, read the [docs index](https://docs.lakebed.dev/llms.txt). It lists every page and section so you can fetch only the one you need.
