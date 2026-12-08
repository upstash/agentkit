# @upstash/agentkit-eve

## 0.22.0

### Patch Changes

- bfc010d: Fixes from testing the packages as a user would.

  - **Index errors:** "no index slots left" names only old AgentKit indexes that exist; with none, it says to drop an index the database no longer uses. "exists with a different definition" no longer says to stop every client: the client that hit it retries on its next read.
  - **Search tools:** a `noTokenize()` field is described to the model as an exact-value field, not fuzzy text.
  - **TanStack AI:** `upstashPersistence()` without a `bucket` no longer returns an `artifacts` store, so `withGenerationPersistence()` works without Upstash Blob (TanStack needs `artifacts` and `blobs` together). `upstashMemory()` logs an index error once, since `memoryMiddleware` only reports recall errors to devtools. `upstashCredentials()` and `upstashMcpSessionStore()` warn when `encryptionKey` is passed as `undefined` (e.g. an unset env var), and a failed decrypt says the key is wrong or the entry was copied.
  - **Eve:** `@upstash/agentkit-eve` no longer depends on `@upstash/agentkit-ai-sdk`, which it never imported. README import table names `UpstashSandbox`; the extension's `chatHistory.indexName` docs describe the shared index.

- Updated dependencies [f43edd7]
- Updated dependencies [bfc010d]
  - @upstash/agentkit-sdk@0.22.0

## 0.21.0

### Minor Changes

- dae29d8: `redisDocuments()` names its compare-and-set lua script in Upstash's script stats (`agentkit-eve-js-memory_document_cas`) and takes `enableUpstashScriptFlags`. Unset, the script is sent with the `script_name` and `allow-key-locking` flags and, if the server rejects them, sent again without them after a one-time warning. `false` never sends the flags; `true` always does and throws on a rejection.

### Patch Changes

- Updated dependencies [dae29d8]
  - @upstash/agentkit-sdk@0.21.0
  - @upstash/agentkit-ai-sdk@0.21.0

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

- Updated dependencies [f5d4cae]
- Updated dependencies [4b04fc0]
  - @upstash/agentkit-ai-sdk@0.20.0
  - @upstash/agentkit-sdk@0.20.0

## 0.19.0

### Patch Changes

- 1df10cc: Rebuild the eve extension on eve 0.91.0 and raise its `eve` peer floor to `>=0.91.0`. The manifest records the eve version the dist was built with, and eve 0.90.x and older refuse a dist built with 0.91.0 ("was built with eve 0.91.0. Upgrade eve to 0.91.0 or later"), so the previous `>=0.85.0` floor admitted versions that fail at `eve build`.

  Both `eve` peer ranges now also admit eve 1.0 prereleases (`|| >=1.0.0-0`). semver never matches a prerelease against `>=0.x`, so `npm install eve@latest` (now `1.0.0-rc.1`) failed with ERESOLVE against `@upstash/agentkit-eve` and `@upstash/agentkit-eve-extension`. A dist built on 0.91.0 builds cleanly on `eve@1.0.0-rc.1`.

## 0.18.0

### Minor Changes

- 3b92234: Migrate to eve 0.87 and raise the `eve` peer floor to `>=0.87.0`. `redisMemory()` no longer registers the `compaction.completed` recall hook that eve 0.84 removed, which made `eve build` reject the whole slot ("provider.recall Unknown key compaction.completed"); `save_memory` now takes its ordering sequence from the turn that recalled, since eve's memory tools context no longer carries `turn`. `UpstashSandbox` implements eve's connection-based sandbox provider contract (`prepare` via `ctx.populate`, a byte-level `connection`, `onSessionEnd`): `start` is now an idempotent upsert keyed on the session id, `resume` throws eve's `SandboxSessionGoneError` when the box is gone, and a writable `stdin` is rejected. Apps on eve 0.84–0.86 should upgrade eve (their `./sandbox` and `./memory` entries were already broken on those versions).

## 0.16.1

### Patch Changes

- bc59588: `UpstashSandbox` now works on eve 0.75 and later: the provider handle uses eve's renamed `onSandboxStop` / `onSandboxDelete` hooks (the old names are never called by eve 0.75+, so boxes were not paused or deleted). `setNetworkPolicy` is typed by the exported `UpstashSandboxSession`, since eve removed `MutableNetworkSandboxSession`. The `eve` peer floor is raised to `>=0.75.0`.

## 0.15.1

### Patch Changes

- Updated dependencies [37fb3c7]
  - @upstash/agentkit-ai-sdk@0.15.1

## 0.14.1

### Patch Changes

- 1651ae2: `redisDocuments()` now runs its compare-and-swap Lua script with the `allow-key-locking` flag, so Upstash locks only the document's key instead of the whole database while the script runs.

## 0.13.0

### Minor Changes

- 8b8163e: feat!: port the Upstash Box sandbox to eve's sandbox **provider** API (`UpstashSandbox`), and require
  `eve` `>=0.65.0` and `@upstash/box` `>=0.7.1`

  eve 0.64.0 removed sandbox **backends**: the `SandboxBackend*` types `upstash()` implemented and the
  object form `defineSandbox({ backend, bootstrap, onSession })` it plugged into. On eve ≥0.64,
  `@upstash/agentkit-eve/sandbox` could still be imported, but nothing could use it, and its types
  no longer compiled. It is replaced by an eve **sandbox provider**, used like eve's `VercelSandbox`:

  ```ts
  // agent/sandbox.ts
  import { defineSandbox } from "eve/sandbox";
  import { UpstashSandbox } from "@upstash/agentkit-eve/sandbox";

  export const environment = UpstashSandbox.environment({
    runtime: "node",
    async prepare(sandbox) {
      await sandbox.setNetworkPolicy("allow-all");
      await sandbox.run({ command: "sudo apt-get install -y jq" });
    },
  });

  export default defineSandbox(() => environment.open());
  ```

  Migrating from `upstash()`: `bootstrap` becomes the environment's `prepare`, `onSession`'s
  `use({ networkPolicy })` becomes `environment.open({ networkPolicy })`, and `revalidationKey` goes away.
  The `redis`, `templatePrefix` and `enableTelemetry` options are removed: the prepared Box snapshot id is
  now stored in eve's build output, so the Redis template registry is no longer needed. `name` is no
  longer accepted, because every session gets its own uniquely named box.

  Behaviour changes, all following eve's provider contract:

  - **Prepare** runs at `eve build` and bakes eve's workspace seeds, **skills** (`$HOME/.agents/skills`,
    new) and your `prepare` hook into one Box snapshot. With nothing to bake, no box is created.
  - **Resume** reattaches to the session's box and **fails if it is gone**, instead of silently creating
    an empty one; `sandbox.delete()` starts a fresh box. A deleted prepared snapshot also fails loudly
    with rebuild/redeploy guidance, instead of falling back to an empty box.
  - **Commands** run over Box's streaming exec sessions: stdout and stderr are separate (previously the
    combined output was reported as stderr on failure), `env` reaches every command in a `&&` chain, and
    **a cancelled turn kills the running command** (previously it kept running). `spawn` streams output
    live instead of replaying it after exit.
  - Network egress stays deny-all by default; Box keeps the policy on the box across pause/resume.

  The package's `eve` peer moves `>=0.45.2` → **`>=0.65.0`** for all entry points; memory, tools, auth
  and search are otherwise unchanged. `@upstash/box` (optional peer) moves `>=0.5.0` → **`>=0.7.1`**.

  Verified against real Upstash Box: the full prepare → start → stop → resume → delete cycle, streaming
  and kill, abort, and network policies. Also verified end to end: `eve build` plus a two-turn eval in
  which eve's built-in `bash` tool read the seeded workspace, a skill and the `prepare` output, and read a
  file written in turn 1 back in turn 2.

## 0.12.0

### Minor Changes

- 2318132: fix!: correct the `eve` peer floor to `>=0.45.2` — `0.9.0` declares an eve range its own `./memory`
  subpath cannot run on

  `0.9.0` declares `eve: ">=0.32.0"`, but the `@upstash/agentkit-eve/memory` subpath it shipped
  imports `eve/memory` and `eve/memory/file`, which eve added in **0.45.1** and **0.45.2**. So on any
  eve from 0.32.0 through 0.45.1 the install succeeds — the declared range says it is fine — and then
  the first `import { redisMemory } from "@upstash/agentkit-eve/memory"` dies at module load with
  `ERR_PACKAGE_PATH_NOT_EXPORTED: Package subpath './memory/file' is not defined by "exports" in
.../eve/package.json`. Nothing catches it earlier: npm has no complaint to make, and `tsc` with
  `skipLibCheck: true` — what the `eve` scaffold ships — type-checks the app clean. Only with
  `skipLibCheck: false` do the two `TS2307: Cannot find module 'eve/memory'` / `'eve/memory/file'`
  errors surface from `dist/memory.d.ts`.

  The peer moves `">=0.32.0"` → `">=0.45.2"`, so that install is now the error it always should have
  been. Verified on real installs of the published `0.9.0`: eve 0.45.1 fails, eve 0.45.2 imports the
  subpath fine.

  **This is the range being corrected, not the code being restricted — no runtime behaviour changed.**
  The root `.` (`defineSearchTools`, `defineCachedTool`, `defineMemoryRecallTool` /
  `defineMemorySaveTool`, `createRateLimitAuth`) and `./sandbox` (`upstash()`) entry points still load
  and type-check on eve as far back as 0.32.0, exactly as they did in `0.9.0`; a package has one peer
  range for its whole public surface, so it has to name the highest floor any entry point needs. If
  you only use those entry points and are pinned below eve 0.45.2, `0.9.0` keeps working — you will
  just see a peer warning on install, or stay on `0.9.0`.

  `@upstash/agentkit-eve-extension` is untouched: its own `eve` floor (`>=0.63.0`) is set by its built
  extension manifest and is already correct.

## 0.9.0

### Minor Changes

- 0117c2e: feat(eve): add `@upstash/agentkit-eve/memory` — Upstash Redis behind eve's memory slots

  A new subpath with two integrations for eve's [memory](https://eve.dev/docs/memory) feature
  (`agent/memory/<slot>.ts`), because eve exposes two different seams:

  - **`redisDocuments()`** — a `MemoryDocumentBackend` for eve's built-in `fileMemory()`, replacing its
    Vercel Blob storage: `fileMemory({ backend: redisDocuments() })`. Without a `backend`,
    `fileMemory()` only resolves storage under `eve dev` and on Vercel with a Blob store attached.
  - **`redisMemory()`** — a full `MemoryProvider` over the SDK's `AgentMemory`: ranked BM25 recall at
    `turn.started` / `compaction.completed`, capture at `turn.completed`, and the tools
    `<slot>__save_memory`, `<slot>__search_memory`, `<slot>__read_session` and `<slot>__forget_memory`,
    bound to the slot's locked scope. Where `fileMemory()` replays one curated document, this recalls
    the top-K memories relevant to the current turn and needs no tool call to remember anything.

  Both are additive: `defineMemoryRecallTool` / `defineMemorySaveTool` are unchanged and remain the
  right choice for model-driven memory with no slot.

  **Requirements.** The subpath imports `eve/memory` and `eve/memory/file` (added in eve 0.45.1 and
  0.45.2), so it needs **eve ≥ 0.45.2** — the package's `eve` peer stays `>=0.32.0` because the root
  and `./sandbox` entry points still work further back. The `@upstash/redis` peer floor moves to
  **`>=1.38.4`**, whose read-your-writes fix `redisDocuments()` relies on.

  **`redisMemory()` options:** `rememberMessages` (default `true`, meaning `"fromUser"`; also `"all"`,
  `"fromModel"`, `false`), `maxRecallCharacters` (4000), `maxMemoryCharacters` (2048), plus `topK`,
  `minScore`, `prefix`, `indexName`.

  Three behaviours worth knowing before you configure it:

  - **Automatic recall injects saved facts only.** Captured messages share the store but not the
    ranking, and are reached on demand through `search_memory` / `read_session`. Otherwise a stored
    _"What do you remember?"_ outranks real facts on the next identical question.
  - **`forget_memory` redacts rather than deletes.** The text is erased and the entry marked deleted,
    so it can never be recalled or searched again, but `read_session` renders it as `[redacted]` — a
    silent gap invites re-deriving the very thing that was removed.
  - **`"all"` and `"fromModel"` do not get `forget_memory`.** Those modes store the assistant's
    replies, and a reply confirming a deletion quotes the text it deleted — so erasing something would
    write a fresh copy of it. They contribute `save_memory`, `search_memory` and `read_session` only.

  Everything the slot keeps lives in one keyspace of its own (`agentkit:memorySlot`) with `sessionId`,
  `source` and `deleted` indexed, so there is no separate transcript store to fall out of sync.
  Recalled memories are tagged `session=<id>`, and `read_session` replays that session in order.

### Patch Changes

- Updated dependencies [0117c2e]
  - @upstash/agentkit-sdk@0.9.0
  - @upstash/agentkit-ai-sdk@0.9.0

## 0.8.0

### Minor Changes

- f426c7d: feat(eve/sandbox): implement the `delete()` sandbox-handle method (eve 0.47)

  eve 0.47.0 added a required `delete(options?: SandboxDeleteOptions)` to
  `SandboxBackendHandle`, so the Box-backed handle stopped satisfying the interface
  (`TS2741: Property 'delete' is missing …`). It now implements it: `delete()` calls
  `box.delete()` — Upstash Box's permanent teardown — instead of the `box.pause()`
  that `stop()`/`shutdown()` use to keep the box reattachable. Per eve's contract it
  destroys only _disposable_ state: the prewarmed template snapshot and its Redis
  `templateKey → snapshotId` registry entry are left intact, so eve provisions the
  session's replacement box from the same template. Provider errors reject (eve then
  preserves the reconnect state for a retry), `options.abortSignal` is honoured before
  the call, and a deleted handle turns further `delete`/`stop`/`shutdown` calls into
  no-ops (eve still pauses deleted handles at server shutdown).

  The `eve` devDependency of `packages/eve` moves to `^0.47.3`. The `eve` peer range
  stays `>=0.32.0`: the built `dist` names no post-0.32 type and was re-verified against
  eve 0.32.0 and 0.46.1.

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
  - @upstash/agentkit-ai-sdk@0.6.0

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

## 0.3.0

### Minor Changes

- 463c788: Add `@upstash/agentkit-eve-extension`: AgentKit as a mountable eve extension (eve ≥0.24). One file in `agent/extensions/` composes memory tools, schema-aware Redis Search tools, an opt-in durable chat-history hook, and a memory instructions fragment under one namespace.

  `@upstash/agentkit-eve` moves to **eve 0.24.6** and **ai 7.0.30** (stable). Breaking: eve ≥0.24 replaced the sandbox backend handle's `dispose()` with `shutdown()` (fires only on server shutdown; the Upstash Box backend now pauses the box), and the `eve` peer range is now `>=0.24.0`.

## 0.2.2

### Patch Changes

- 0970c09: change network policy to open boxes with allow-all network

## 0.2.1

### Patch Changes

- fcc8eb1: Add baseSnapshot parameter to upstash sandbox

## 0.2.0

### Minor Changes

- 7f706d0: Tenant-isolation hardening, a type-safe reactive search index, and a consistent `prefix`/`indexName`/`userId`/`toolName` API. Contains breaking changes.

  **Tenant isolation**

  - `ChatHistory` is keyed per user (`<prefix>:<userId>:<sessionId>`), so a chat can never be read or overwritten by a different user. Every method takes a single object; `userId`/`sessionId` are required, validated non-empty, and rejected if they contain the `:` key separator (which would otherwise let keys collide across users).
  - `AgentMemory` requires a non-empty `userId` on every call (no silent shared bucket) and rejects a `:` in `userId`; `add`/`recall` take a single object param.
  - `ToolCache` keys are `<prefix>:<userId>:<toolName>:<hash>` — scoped per user, then per tool; `userId`/`toolName` are rejected if they contain `:`.
  - `createRateLimit`/`createRateLimitAuth` require an explicit `limiter` (removed `limit`/`window`); eve's `createRateLimitAuth` requires `identifier` (no implicit global bucket) and counts only `POST` requests, so a turn (a message `POST` plus its follow-up stream `GET`) is charged once, not twice.
  - The eve sandbox denies network egress by default. Its `upstash()` backend config is now the `@upstash/box` `BoxConfig` passed through verbatim (`runtime`/`size`/`apiKey`/`keepAlive`/`initCommand`/`env`/`skills`/…) plus an optional `redis`/`templatePrefix` — the invented `resources.vcpus` hint and runtime-string coercion (`"node24"`) are removed (use `runtime`/`size` as Box expects), and `networkPolicy` is no longer a config knob (egress is governed by the deny-all default plus per-session `use({ networkPolicy })`).
  - The eve sandbox now reuses prewarmed Box snapshots correctly: the `templateKey → snapshotId` map is stored in a durable Redis registry (Box has no static snapshot lookup, and `prewarm`/`create` run in different processes), so `create` restores the prewarmed template instead of spinning a fresh, empty box. `prewarm` builds no box when there's nothing to bake. It also bridges Eve's `/workspace` root to Box's `/workspace/home` working directory in both file ops and raw commands, so the agent's `find`/`grep`/file tools hit the right directory.
  - The eve sandbox now reuses one box per conversation instead of creating a new box on every session open: `create` reattaches to the box from `existingMetadata` (Eve re-opens a session many times per turn) and `dispose` no longer tears the box down. `keepAlive` defaults to `false` (Box's pause-based idle lifecycle), so idle boxes are auto-paused/reaped rather than leaked.
  - The eve sandbox no longer silently drops Eve's per-domain network rules. Box's network policy is a plain domain/CIDR allow-list, so a policy carrying `transform` (firewall header injection / credential brokering) or `forwardURL` now **throws** instead of being quietly reduced to a bare allow-list (which would send the request unauthenticated). For credential brokering, set Box's `attachHeaders` at backend creation via `upstash({ attachHeaders })`.
  - `createRateLimit`'s `redis` is now optional and defaults to `Redis.fromEnv()`, matching the "`redis` defaults everywhere" convention — previously it was the one feature that required an explicit client.

  **Reactive search index**

  - New `ReactiveSearchIndex` provisions the Upstash index on the first read (`query`/`aggregate`/`count`) via `existsOk` + retry; writes go straight to Redis, so features never create the index on the write path. Replaces the internal `withIndex` helper.

  **API naming (consistent across features)**

  - `prefix` — base key prefix (was `namespace`).
  - `indexName` — explicit Redis Search index name, separate from `prefix` (was `name`).
  - `userId` — per-call tenant scope for memory/tools (was the per-call `namespace`).
  - `toolName` — per-tool cache segment.

  **Removed**

  - The `Rag` primitive — use the schema-driven search tools (`createSearchToolDefs`/`createSearchTools`/`defineSearchTools`) over your own documents instead.
  - `search-index.ts`/`RedisSearchIndex` (folded into `AgentMemory` + `ReactiveSearchIndex`).
  - ai-sdk singular `cachedTool` — use `cachedTools(map, { userId })` (the tool name comes from the map key).
  - `ChatHistory.createChat`/`setTitle`, the unused `metadata` field on `ChatRecord`/`MemoryRecord`, and the `@upstash/agentkit-sdk/testing` (`MockModel`) subpath.

  **Other**

  - `Ratelimit` + `Duration` are re-exported from every package, so you never import or install `@upstash/ratelimit` directly.
  - Bumped the eve peer to `^0.13.1`.

### Patch Changes

- Updated dependencies [7f706d0]
  - @upstash/agentkit-sdk@0.2.0
  - @upstash/agentkit-ai-sdk@0.2.0

## 0.1.0

### Minor Changes

- 21e402b: Initial release of Redis AgentKit.

  - **@upstash/agentkit-sdk** — core primitives on Upstash Redis: agent memory, semantic cache, tool-call cache, and RAG, with search powered by Upstash Redis Search's `$smart` fuzzy operator (no vector database required).
  - **@upstash/agentkit-ai-sdk** — Vercel AI SDK adapter: semantic-cache + rate-limit model middleware, tool-call caching, and memory / Redis-Search tools.
  - **@upstash/agentkit-eve** — Vercel Eve adapter: cached tools, memory tools, model wrappers, and an Upstash Box code-execution sandbox backend.

### Patch Changes

- Updated dependencies [21e402b]
  - @upstash/agentkit-sdk@0.1.0
  - @upstash/agentkit-ai-sdk@0.1.0
