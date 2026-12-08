# @upstash/agentkit-eve-extension

## 0.22.0

### Patch Changes

- f43edd7: With `chatHistory` on, each message is now appended to the stored chat in one request instead of reading the whole transcript twice and writing it back, so traffic per message no longer grows with the session.
- 0411391: Built with eve 1.9.0, so the `eve` peer is now `>=1.9.0`. eve refuses an extension built with a newer eve than its own, and this release is built with 1.9.0. On eve 1.0.x through 1.8.x, stay on `@upstash/agentkit-eve-extension@0.21.0`.
- bfc010d: Fixes from testing the packages as a user would.

  - **Index errors:** "no index slots left" names only old AgentKit indexes that exist; with none, it says to drop an index the database no longer uses. "exists with a different definition" no longer says to stop every client: the client that hit it retries on its next read.
  - **Search tools:** a `noTokenize()` field is described to the model as an exact-value field, not fuzzy text.
  - **TanStack AI:** `upstashPersistence()` without a `bucket` no longer returns an `artifacts` store, so `withGenerationPersistence()` works without Upstash Blob (TanStack needs `artifacts` and `blobs` together). `upstashMemory()` logs an index error once, since `memoryMiddleware` only reports recall errors to devtools. `upstashCredentials()` and `upstashMcpSessionStore()` warn when `encryptionKey` is passed as `undefined` (e.g. an unset env var), and a failed decrypt says the key is wrong or the entry was copied.
  - **Eve:** `@upstash/agentkit-eve` no longer depends on `@upstash/agentkit-ai-sdk`, which it never imported. README import table names `UpstashSandbox`; the extension's `chatHistory.indexName` docs describe the shared index.

- Updated dependencies [f43edd7]
- Updated dependencies [bfc010d]
  - @upstash/agentkit-sdk@0.22.0

## 0.21.0

### Patch Changes

- Updated dependencies [dae29d8]
  - @upstash/agentkit-sdk@0.21.0

## 0.20.0

### Minor Changes

- b12f146: Support eve 1.0 (`eve@1.0.1`).

  - `@upstash/agentkit-eve-extension` is now built with eve 1.0.1 and needs eve `>=1.0.1`. On eve 0.91, stay on `@upstash/agentkit-eve-extension@0.19`.
  - `@upstash/agentkit-eve` keeps its `eve` peer range (`>=0.87.0 || >=1.0.0-0`). `redisMemory()` tools now show readable activity labels ("Saving to memory", "Searching memory", ...) instead of the prefixed tool name.

- 4b04fc0: Hybrid memory recall, and one search index for memory and chat history.

  - **Hybrid recall:** memory `text` is now a Redis Search `HYBRID` field, and recall with a query merges keyword (`$smart`) and semantic (`$ann`) results with `$rrf`. Upstash Redis Search embeds the text itself. A query like "what should I cook?" now finds "The user is vegetarian." `minScore` now switches recall to keyword only, above that BM25 floor: hybrid scores have no cutoff, so leave it unset for hybrid recall. If the server rejects a hybrid query, recall warns and uses keyword for that call.
  - **One index:** with default settings, `AgentMemory` and `ChatHistory` share one index, `agentkit`, over `agentkit:memory:` and `agentkit:chat:`, so they work on a database that allows only one index (Upstash's Free plan). Chats are told apart from memories by `sessionId`, so chats saved by earlier versions are still listed and never recalled as memories. It is the same index the Python package (`upstash-hermes-memory`) uses. A store with its own `prefix`, `indexName` or `metadataSchema` keeps its own index.
  - Needs `@upstash/redis` 1.41.0 or later.

  **Upgrading:** keys and documents are unchanged; chats and memories saved by earlier versions are found by the new index. Indexes created by earlier versions (`agentkit_memory`, `agentkit_chat`, and any custom memory index) have a `TEXT` field where a `HYBRID` one is now needed:

  - **Default settings:** `agentkit_memory` and `agentkit_chat` are no longer used. On a database with one index slot (Free plan), drop them with `SEARCH.DROP` before upgrading, or reads fail with an error that names them. Elsewhere they can be dropped any time.
  - **Custom `prefix` / `indexName`:** the existing memory index fails with an error that says to run `SEARCH.DROP <index>`; documents are kept and indexed again on the next read.
  - `createSearchTools` over an index you created yourself keeps working as before.

### Patch Changes

- Updated dependencies [4b04fc0]
  - @upstash/agentkit-sdk@0.20.0

## 0.19.0

### Minor Changes

- 1df10cc: Rebuild the eve extension on eve 0.91.0 and raise its `eve` peer floor to `>=0.91.0`. The manifest records the eve version the dist was built with, and eve 0.90.x and older refuse a dist built with 0.91.0 ("was built with eve 0.91.0. Upgrade eve to 0.91.0 or later"), so the previous `>=0.85.0` floor admitted versions that fail at `eve build`.

  Both `eve` peer ranges now also admit eve 1.0 prereleases (`|| >=1.0.0-0`). semver never matches a prerelease against `>=0.x`, so `npm install eve@latest` (now `1.0.0-rc.1`) failed with ERESOLVE against `@upstash/agentkit-eve` and `@upstash/agentkit-eve-extension`. A dist built on 0.91.0 builds cleanly on `eve@1.0.0-rc.1`.

## 0.17.0

### Minor Changes

- 8ee035f: Rebuild on eve 0.85.0 and migrate to the eve 0.84+ extension API, fixing `eve build` on eve 0.84.0 and later (the previous dist was rejected with "uses an old epoch-based distribution manifest"). The `eve` peer is now `>=0.85.0`: the new manifest records the eve version it was built with, and older eve releases refuse it. The chat-history hook now captures user text on `delivery.consumed` and assistant replies from `content.completed` (reply-phase text parts); the optional `userId` function receives the session `ctx` typed as `Pick<SessionFrame, "session">`.

## 0.16.1

### Patch Changes

- bc59588: Rebuild against eve 0.83.0 and raise the `eve` peer floor to `>=0.83.0`. The compiled extension now declares tool contract 102, dynamicTool 92 and hook 51, which only eve 0.83.0 accepts (0.82.0 and earlier reject them; eve 0.83.0 also rejects the tool 96 / dynamicTool 88 / hook 48 stamps of an eve 0.82.0 build).

## 0.16.0

### Minor Changes

- 78c22bd: fix!: rebuild the extension against `eve` 0.74.0 and raise the `eve` peer floor to `>=0.74.0`

  `@upstash/agentkit-eve-extension@0.15.0` fails `eve build` on eve 0.72.x and newer with
  `Selected module binding "extensions/agentkit.ts" has no compile or runtime usage.`: eve 0.72.0 dropped
  tool contract 71 (the stamp 0.15.0 carries).

  The dist is now built with **eve 0.74.0** (`builtWithEve: "0.74.0"`) and its
  `dist/extension/_manifest.json` stamps tool contract **78**, dynamicTool **73** and hook **39**
  (previously 71 / 68 / 35, built with eve 0.69.0 in `@upstash/agentkit-eve-extension@0.15.0`). 0.74.0 is
  the first eve that accepts them (0.72.0–0.73.0 refuse them), so the peer range moves
  `">=0.69.0"` → **`">=0.74.0"`**: an eve that cannot run this dist is rejected at install
  (`ERESOLVE`) instead of failing at `eve build`.

  **Upgrading:** move your app to `eve@^0.74.0` or newer together with this release. If you must stay on
  eve 0.69–0.71, stay on `@upstash/agentkit-eve-extension@0.15.0`.

  **No behaviour or API changed**: the same extension source recompiled against a newer eve.

## 0.15.0

### Minor Changes

- 2a8ec7e: fix!: rebuild the extension against `eve` 0.69.0 and raise the `eve` peer floor to `>=0.69.0`

  eve 0.69.0 dropped tool contract 59, dynamicTool 56 and hook 29, which are the contracts
  `@upstash/agentkit-eve-extension@0.14.0` (built with eve 0.68.0) requires. On eve 0.69.0, 0.14.0
  installs cleanly and then fails `eve build` with
  `Selected module binding "extensions/agentkit.ts" has no compile or runtime usage.`

  The dist is now built with **eve 0.69.0** and its `dist/extension/_manifest.json` stamps tool
  contract **71**, dynamicTool **68** and hook **35** (previously 59 / 56 / 29). 0.69.0 is the first eve
  that accepts them (0.65.0–0.68.0 accept none of the three), so the peer range moves `">=0.68.0"` →
  **`">=0.69.0"`**: an eve that cannot run this dist is rejected at install (`ERESOLVE`) instead of
  failing at `eve build`.

  **Upgrading:** move your app to `eve@^0.69.0` together with this release. If you must stay on eve 0.68,
  stay on `@upstash/agentkit-eve-extension@0.14.0` (it does not work on eve 0.69).

  **No behaviour or API changed**: the same extension source recompiled against a newer eve. The mount,
  its options, every contributed tool and hook, and everything written to Redis are unchanged.

## 0.14.0

### Minor Changes

- e89a0dd: fix!: rebuild the extension against `eve` 0.68.0 and raise the `eve` peer floor to `>=0.68.0`

  The dist is now built with **eve 0.68.0** and its `dist/extension/_manifest.json` stamps tool
  contract **59**, dynamicTool **56** and hook **29** (previously 55 / 52 / 25, built with 0.65.0).
  0.68.0 is the first eve that accepts all three: 0.67.0–0.67.2 accept dynamicTool 56 but not tool 59 or
  hook 29, and 0.65.0–0.66.3 accept none of them. The peer range therefore moves `">=0.65.0"` →
  **`">=0.68.0"`**, so an eve that cannot run this dist is rejected at install (`ERESOLVE`) instead of
  installing cleanly and then failing at `eve build` with
  `Selected module binding "extensions/agentkit.ts" has no compile or runtime usage.`

  **Upgrading:** move your app to `eve@^0.68.0` together with this release. If you must stay on
  eve 0.65–0.67, stay on `@upstash/agentkit-eve-extension@0.13.0`, which also keeps working on eve 0.68.

  **No behaviour or API changed**: the same extension source recompiled against a newer eve. The mount,
  its options, every contributed tool and hook, and everything written to Redis are unchanged.

## 0.13.0

### Minor Changes

- 8b8163e: fix!: rebuild the extension against `eve` 0.65.0 and raise the `eve` peer floor to `>=0.65.0` —
  `0.12.0` cannot build on any eve released after it

  `0.12.0` ships a `dist/extension/_manifest.json` built with **eve 0.63.0**, stamping tool contract
  **53**, dynamicTool **51** and hook **24**. **eve 0.64.0 dropped all three at once**, while
  `0.12.0`'s peer range `">=0.63.0"` still admits it. So
  `npm install eve@latest @upstash/agentkit-eve-extension@latest` resolves cleanly, and then the first
  `eve build` fails with the one-line error eve reports for a mount it cannot use:

  ```
  Selected module binding "extensions/agentkit.ts" has no compile or runtime usage.
  ```

  Nothing catches it earlier: the install is silent, and the error never mentions contracts, versions
  or the extension package. `eve dev`, `eve eval` and `eve start` fail the same way. Verified on a fresh
  consumer with eve 0.64.1 and 0.65.0 (the current `latest`).

  The rebuilt dist stamps **tool 55 / dynamicTool 52 / hook 25** (`builtWithEve` 0.65.0). 0.65.0 is the
  first eve accepting tool 55, so the peer moves `">=0.63.0"` → **`">=0.65.0"`** and an eve that cannot
  run this dist is rejected at install (`ERESOLVE`) instead of failing at build time.

  **No behaviour changed and no API changed**: the same extension source recompiled against a newer
  eve. Every contribution is unchanged (`recall_memory` / `save_memory`, the dynamic `search` /
  `search_aggregate` / `search_count` and `search_chat_history` / `read_chat_history` tools, the
  `chat_history` hook and the memory instructions fragment), and the `zod: "^4.4.3"` range `0.12.0`
  shipped for the dual-zod dedupe fix is kept.

  If you are pinned to eve 0.63.0, stay on `0.12.0`.

## 0.12.0

### Patch Changes

- ae3db83: fix: widen the `zod` dependency to `^4.4.3` so the search tools stop silently disappearing

  **If you mount this extension with `search` configured, `0.11.0` almost certainly lost all three of its
  search tools without telling you.** `agentkit__search`, `agentkit__search_aggregate` and
  `agentkit__search_count` never got registered, so the agent simply behaved as though searching was not
  available. `eve build` stayed green, the mount reported no error, and the extension's other
  contributions (`recall_memory`, `save_memory`, the chat-history hook and the instructions fragment) kept
  working — which made this look like a modelling or prompting problem rather than a broken install. The
  only visible trace was a line in the server log at the start of every session:

  ```
  [eve:dynamic-tools] Dynamic tool resolver (session.started) failed — skipping its complete result.
    { error: "Cannot read properties of undefined (reading 'push')" }
  ```

  The cause was this package's own dependency range, not your app. `0.11.0` pinned `"zod": "4.4.3"`
  **exactly**, while its sibling `@upstash/agentkit-sdk` asks for `"^3.23.8 || ^4"`. npm and pnpm both
  satisfy those two ranges with **two different copies of zod**: the sdk gets whatever `zod@4` is current
  (today 4.6.5) and this package gets its own nested 4.4.3. zod changed its internal schema
  representation in **4.6.0**, so a schema object built by zod ≥4.6.0 cannot be read by zod <4.6.0. The
  search tools build their input schemas through the sdk and then convert them with this package's zod, so
  across two copies that conversion threw, the resolver failed, and eve dropped the tools.

  The fix is one character of dependency metadata: `"zod": "4.4.3"` → **`"zod": "^4.4.3"`**. Normal
  resolution now dedupes both packages onto a single shared zod instance and the conversion succeeds. No
  source code, no API and no runtime behaviour changed — the same build output ships, and the extension
  still requires zod 4.

  You do not need to change anything in your app. Upgrade, reinstall so the tree dedupes, and the three
  search tools come back. If you want to confirm it, a single turn that calls `agentkit__search_count` is
  enough — and note that `eve build` succeeding never proved these tools were mounted, because eve only
  resolves dynamic tools when a session starts.

  This affected every consumer install regardless of package manager, and was invisible to this repo's own
  test suite and CI: the workspace lockfile happens to resolve both packages to the same zod, so the
  in-repo end-to-end eval passed while real installs were broken.

## 0.11.0

### Minor Changes

- 3a6b0b5: fix: work on eve 0.63.0 — rebuild against it, raise the `eve` peer floor to `>=0.63.0`, and make the
  schema-derived search tools replayable

  **`0.10.0` is broken on `eve@latest`.** eve 0.63.0 (2026-09-19) dropped the `dynamicTool` 29 contract
  that `0.10.0`'s manifest (built with eve 0.52.2) requires, so a fresh consumer installing `eve@latest` +
  `@upstash/agentkit-eve-extension@latest` installs cleanly and then fails `eve build` with
  `Selected module binding "extensions/agentkit.ts" has no compile or runtime usage.` — every one of the
  extension's contributions is gone. eve 0.55.0 through 0.62.0 still accepted `0.10.0`; 0.63.0 is the first
  release that does not.

  The `dist` is rebuilt with **eve 0.63.0**, which re-stamps `dist/extension/_manifest.json` from
  **tool 30 / dynamicTool 29 / hook 20** to **tool 53 / dynamicTool 51 / hook 24** (`extension` 1,
  `instructions` 2, `config` 1 and `formatVersion` 2 unchanged). 0.63.0 is the only release accepting the new
  stamps — 0.62.0 rejects tool 53 / dynamicTool 51 — so the `eve` peer moves `">=0.55.0"` → `">=0.63.0"`.
  Verified by packing the rebuilt extension into a real eve app: on eve 0.62.0 it fails `eve build` with the
  same _"has no compile or runtime usage"_, on eve 0.63.0 it builds and mounts all seven tools plus the
  chat-history hook. Anyone pinned to an eve below 0.63.0 should stay on `0.10.0`.

  **One source change, also a fix:** since eve 0.59.0 dynamic tools are replayed from a durable JSON
  snapshot, and a live schema captured from a resolver is rejected at session start (`Dynamic tool
"agentkit__search" callback "inputSchema" has a non-serializable capture` — logged, and the tool silently
  never mounts). `search`, `search_aggregate` and `search_count` passed eve the live zod schema derived from
  your `search.schema`, so on eve 0.59–0.62 the extension mounted without its three search tools. They now
  hand eve plain JSON Schema (`z.toJSONSchema(...)`, computed in the resolver), which eve rehydrates into its
  own validator; the model sees the same fields and descriptions as before. The mocked smoke eval in
  `examples/eve-extension-demo` now calls `agentkit__search_count` so a dynamic tool that fails to mount
  fails the eval instead of a log line nobody reads.

  `@upstash/agentkit-eve` gets no release here: its `dist` is byte-identical to the published `0.9.0`, so
  only its devDependency moved.

## 0.10.0

### Minor Changes

- b524fcf: fix!: rebuild against eve 0.52.2 and raise the `eve` peer floor to `>=0.52.2`

  The extension is now built with **eve 0.52.2**, whose
  `dist/extension/_manifest.json` stamps formatVersion 2 and contracts
  extension 1 / **tool 30** / **dynamicTool 29** / **hook 20** / instructions 2 /
  config 1 — up from **tool 24 / dynamicTool 21 / hook 16** in the published `0.9.0`
  build (eve 0.49.0). All three moving contracts advanced this time.

  **This release fixes a real break in `0.9.0`.** eve 0.50.0 and every release above
  it _dropped_ the contracts the published dist requires, so `0.9.0` installs cleanly
  against its `">=0.48.0"` peer and then fails `eve build` with
  `Selected module binding "extensions/agentkit.ts" has no compile or runtime usage.`
  Anyone on eve ≥0.50.0 needs this version.

  eve 0.52.2 is the only release whose `EXTENSION_CAPABILITY_CONTRACTS` accept the new
  stamps (0.52.0/0.52.1 top out at tool 29, 0.51.1 at tool 27, 0.51.0 at tool 25 /
  hook 18, 0.50.0 at dynamicTool 22 / hook 17), so the `eve` peer moves from
  `">=0.48.0"` to `">=0.52.2"`. Verified by packing the rebuilt extension into a real
  eve app: on eve 0.52.1 it installs cleanly and then fails `eve build` with the message
  above, while eve 0.52.2 builds and mounts all seven tools plus the chat-history hook.

  Note that eve now **drops** contracts out of the middle of its supported range rather
  than only adding new ones — 0.52.2 supports `tool` [1–13, 28, 29, 30] and drops 14–27.
  A newer eve is therefore no longer automatically compatible, and a floored peer with no
  ceiling is not by itself a guarantee; always re-derive the floor from the freshly built
  manifest.

  No extension source changed: the `chat_history` hook subscribes only to
  `message.received`/`message.completed` (not the append events cited in eve's drop
  reasons), and nothing here uses `TaskExec.delegated`. All packages build, typecheck and
  pass their tests against eve 0.52.2, and the demo's mocked-model eval is green.

## 0.9.0

### Minor Changes

- 35e3d69: fix!: rebuild against eve 0.49.0 and raise the `eve` peer floor to `>=0.48.0`

  No source changed. The extension's `dist` is rebuilt with eve 0.49.0, which re-stamps the manifest's
  tool contract 21 → 24 (every other contribution contract is unchanged). eve 0.48.0 is the first
  release accepting tool 24, so the `eve` peer moves `">=0.47.0"` → `">=0.48.0"`.

  No 0.47.x works, including 0.47.7 — the tool contract moved twice in three releases (22 → 23 in
  0.47.7, 23 → 24 in 0.48.0). On an unsupported eve the mount contributes nothing and `eve build`
  fails with `Selected module binding "extensions/agentkit.ts" has no compile or runtime usage.`

  This supersedes the unreleased 0.47.6 rebuild (tool 22, floor `>=0.47.5`), which never shipped.

### Patch Changes

- Updated dependencies [0117c2e]
  - @upstash/agentkit-sdk@0.9.0

## 0.8.0

### Minor Changes

- f426c7d: fix!: rebuild against eve 0.47.3 and raise the `eve` peer floor to `>=0.47.0`

  The extension is now built with **eve 0.47.3**, whose
  `dist/extension/_manifest.json` stamps formatVersion 2 and contracts
  extension 1 / **tool 21** / **dynamicTool 21** / **hook 16** / instructions 2 /
  config 1 — up from tool 17 / dynamicTool 18 / hook 14 in the published
  `0.7.0` build (eve 0.44.3). This supersedes the unreleased intermediate rebuilds
  on eve 0.45.0/0.45.2 (tool 18/19), which never shipped.

  eve 0.47.0 is the first release whose `EXTENSION_CAPABILITY_CONTRACTS` accept
  those contracts (0.46.1 tops out at tool 20 / hook 15; 0.45.1–0.46.0 at tool 19 /
  hook 14; 0.45.0 at tool 18; 0.43.0–0.44.4 at tool 17), so the `eve` peer moves
  from `">=0.43.0"` to `">=0.47.0"`. Verified by mounting the rebuilt extension in
  a real eve app: it builds on eve 0.47.0 and fails on 0.46.1. Contribution
  contracts move in _patch_ releases, so always re-derive the floor from the freshly
  built manifest.

  No extension source changed; all packages build, typecheck, lint and pass their
  tests against eve 0.47.3.

## 0.7.0

### Minor Changes

- 55db7e1: feat!: rebuild against eve 0.44 so the extension loads on current eve (fixes #22)

  `@upstash/agentkit-eve-extension@0.6.0` was built with eve 0.32.0, stamping hook
  contract v9 in its `dist/extension/_manifest.json` — a contract eve 0.33.0
  dropped, so the extension failed `eve build` on every eve released after 0.32.0.

  - The extension is now built with **eve 0.44.3** (manifest: formatVersion 2,
    tool 17 / dynamicTool 18 / hook 14 / instructions 2) and loads on
    **eve ≥ 0.43.0**.
  - The extension's `eve` peer dependency is tightened from `"*"` to
    `">=0.43.0"`, so an incompatible eve now fails at install time with an
    actionable message instead of at `eve build`.
  - `@upstash/agentkit-eve`'s `eve` peer is corrected from `>=0.24.0` to
    `>=0.32.0` — the Upstash Box sandbox backend implements the `stop()` handle
    contract eve requires since 0.32.

  No runtime behavior changed; all sources compile and pass unmodified against
  eve 0.44.3.

## 0.6.0

### Minor Changes

- 5c93af5: feat: report the sdk name + version to Upstash via the redis client's telemetry headers

  Every feature that takes a `redis` client now appends its package tag to the client's
  `Upstash-Telemetry-Sdk` header (e.g.
  `@upstash/redis@1.38.0,@upstash/agentkit-sdk@0.2.0,@upstash/agentkit-ai-sdk@0.2.0`), matching
  `@upstash/ratelimit`. No personal data, keys or identifiers are collected. Opt out with
  `enableTelemetry: false` on any config, with the same option on the redis client, or with the
  `UPSTASH_DISABLE_TELEMETRY` env var.

### Patch Changes

- Updated dependencies [5c93af5]
  - @upstash/agentkit-sdk@0.6.0

## 0.5.0

### Minor Changes

- b0ef882: Upgrade to eve 0.32 (repo now builds and tests against eve 0.32.0 / AI SDK 7.0.58).

  `@upstash/agentkit-eve`:

  - The Upstash Box sandbox backend implements eve ≥0.32's `SandboxBackendHandle.stop()` (authored
    `ctx.getSandbox().stop()`): pauses the box, keeps the session reattachable, and rejects on provider
    errors per the contract (`shutdown()` stays best-effort).
  - `defineCachedTool` does not cache streams: eve ≥0.31 lets tool executors be async generators
    (streaming preliminary output snapshots), but a cache hit could never replay them —
    `DefineCachedToolConfig` now rejects async-generator executors at the type level (its `execute`
    must resolve to a value), and a runtime `TypeError` backstops untyped JS callers before the
    generator object would be serialized into the cache.

  `@upstash/agentkit-eve-extension`:

  - The prebuilt `dist/extension` is now built with eve 0.32, so its compatibility manifest requires
    eve 0.32's contribution formats — **consumers need eve ≥0.32** to mount this version of the
    extension. (The eve ≥0.25.3 fix for extensions installed as physical `node_modules` directories
    means the old pnpm-only caveat is gone.)

## 0.4.0

### Minor Changes

- 399b20c: Add `search_chat_history` and `read_chat_history` tools, contributed whenever `chatHistory` is enabled

  Captured transcripts were write-only from the agent's side: the hook persisted every message to
  Upstash Redis, but nothing read them back, so recalling an earlier conversation wasn't possible
  without querying `ChatHistory` from your own code.

  `chatHistory: true` now also contributes two tools over the same store:

  - `<ns>__search_chat_history` — `{ query, target?, limit? }`, a typo-tolerant (`$smart`) search over
    what was said, returning matching chats as summaries (`sessionId`, `title`, `updatedAt`,
    `messageCount`, `score`). The current session is excluded — its text is already in context.
  - `<ns>__read_chat_history` — `{ sessionId, limit? }`, reads one of those chats back (newest messages
    last, capped at 50 per call with a `truncated` flag).

  Both pin `userId` from the session rather than model input, so a chat lookup can only reach the
  current user's own transcripts. They're dedicated tools rather than something you point the generic
  `search` tool at, which means your `search` slot stays free for RAG over your own data. Like the
  search tools they're dynamic, so they don't exist at all when `chatHistory` is off; drop them with
  `disableTool()` if you want capture without model-facing reads.

  The instructions fragment gains a short rule telling the model to look back at past conversations
  when the user refers to one.

## 0.3.1

### Patch Changes

- c198499: Rebuild on eve ≥0.25's dist packaging format (`eve.extension.source`/`.dist`, prebuilt `dist/extension` + compatibility manifest, dist-only tarball). Fixes installing the extension from npm: eve 0.25 rejects the old source-recompile format outright, and the prebuilt dist also removes the need to install `@upstash/agentkit-sdk` alongside the extension. Consumers need eve ≥0.25.2; apps that configure `search` also declare `@upstash/redis` themselves (their own mount file imports the `s` schema builder from it — a mount without `search` needs no extra installs).

## 0.3.0

### Minor Changes

- 463c788: Add `@upstash/agentkit-eve-extension`: AgentKit as a mountable eve extension (eve ≥0.24). One file in `agent/extensions/` composes memory tools, schema-aware Redis Search tools, an opt-in durable chat-history hook, and a memory instructions fragment under one namespace.

  `@upstash/agentkit-eve` moves to **eve 0.24.6** and **ai 7.0.30** (stable). Breaking: eve ≥0.24 replaced the sandbox backend handle's `dispose()` with `shutdown()` (fires only on server shutdown; the Upstash Box backend now pauses the box), and the `eve` peer range is now `>=0.24.0`.
