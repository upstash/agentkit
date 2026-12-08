# @upstash/agentkit-sdk

Core, framework-agnostic primitives for building AI agents on
[Upstash Redis](https://upstash.com/). No vector database required: the search features run on
[Upstash Redis Search](https://upstash.com/docs/redis/search/introduction). Memory recall is hybrid
(keyword and semantic results merged, with the text embedded by Redis itself); chat search uses the
`$smart` fuzzy operator. With default settings, `AgentMemory` and `ChatHistory` share one index,
`agentkit`, so they work on a database that allows only one (the Free plan). Setting `prefix`,
`indexName` or `metadataSchema` gives a store its own index.

```bash
pnpm add @upstash/agentkit-sdk @upstash/redis
```

Every feature takes only the `@upstash/redis` client. The search-backed ones create and own their
Redis Search index internally:

```ts
import { Redis } from "@upstash/redis";
import { AgentMemory, ChatHistory, ToolCache } from "@upstash/agentkit-sdk";

const redis = Redis.fromEnv();
const history = new ChatHistory({ redis });
const memory = new AgentMemory({ redis });
const cache = new ToolCache({ redis });
```

## Chat history

Durable conversation transcripts on Redis Search, the source of truth for a chat. `saveChat` replaces
the whole message array, `appendMessages` adds to it in place; `getChat` / `listChats` /
`searchChats` read it back.

```ts
await history.saveChat({ userId: "user-123", sessionId: "session-abc", messages, title: "Trip planning" });
// Add messages without sending the whole transcript; false when the chat doesn't exist yet.
await history.appendMessages({ userId: "user-123", sessionId: "session-abc", messages: [reply] });

const chat = await history.getChat({ userId: "user-123", sessionId: "session-abc" }); // or null
const chats = await history.listChats({ userId: "user-123", limit: 50 });
const hits = await history.searchChats({ userId: "user-123", query: "wireless headphones", target: "both" });
await history.deleteChat({ userId: "user-123", sessionId: "session-abc" });
```

<details>
<summary>Config, method options &amp; how it's stored</summary>

```ts
new ChatHistory<MyMessage>({
  redis,
  prefix: "agentkit:chat", // optional: base key prefix
  indexName: "my_chats", // optional: Redis Search index name (defaults to the prefix)
  ttlSeconds: 60 * 60 * 24 * 30, // optional: per-chat TTL (default: no expiry)
  extractText: (messages) => ({ userMessages: "...", modelMessages: "..." }), // optional: override text extraction
});
```

- `searchChats` also takes `limit`, `minScore` (BM25 floor, default 0), and `target` (`"user"` | `"model"` | `"both"`).
- `saveChat` is an overwrite, not an append — pass the complete transcript (typically from the route's `onFinish`).
- `appendMessages` adds messages to a saved chat in one request (one Lua script), so the write doesn't grow with the session. It returns `false` without writing when the chat doesn't exist; create it with `saveChat`. `extractText` sees only the appended messages. An optional `title` is set only when the chat has none.

`ChatHistory<TMessage>` is generic over the message type (ai-sdk → `UIMessage`, eve → `EveMessage`).
Each chat is one JSON doc at `agentkit:chat:<userId>:<sessionId>` (keyed per user, so two users can't
collide on a `sessionId`), indexed over `userId` + `sessionId` (filters) and `userMessages` +
`modelMessages` (`$smart` text); the raw `messages` array rides along unindexed.

</details>

<details>
<summary>Security: <code>userId</code> / <code>sessionId</code> are the tenant boundary</summary>

Both are **required, non-empty, and may not contain `:`** (the key separator) — they're the only tenant
boundary, so an empty or separator-bearing value throws rather than silently mis-scoping a chat.
**Derive `userId` from a verified server-side auth source** (Clerk, Auth.js/NextAuth, Supabase Auth,
Auth0, …) — **never from a client-supplied header, query param, or body**, or a caller can impersonate
any user. A chat can't be read or overwritten under a different `userId`.

</details>

## Agent memory

Long-term memory scoped per user, recalled by keyword and by meaning (hybrid search).

```ts
await memory.add({ text: "The user prefers TypeScript", userId: "user-123" });

const hits = await memory.recall({ query: "typescript preference", userId: "user-123", topK: 5 });
await memory.forget("pref-lang", { userId: "user-123" });
```

<details>
<summary>Config, method options &amp; the tenant boundary</summary>

```ts
new AgentMemory({
  redis,
  prefix: "agentkit:memory", // optional: base key prefix
  indexName: "my_memory", // optional: Redis Search index name (defaults to the prefix)
  minScore: 0, // optional: above 0, recall with a query is keyword only, above this BM25 floor
  metadataSchema: undefined, // optional: extra indexed fields — see below
});
```

- `add` takes an optional `id` (a stable id; generated when omitted).
- `recall` takes `topK` (default 5), `minScore`, and an optional `query` — omit it (or pass `""`) to return everything for the user. A `query` that matches nothing returns nothing; there is no fallback to the whole set.
- `list({ userId, filter, limit })` is the filter-first read (unranked); `count({ userId, filter })` reports how many match without fetching them.
- Stored at `agentkit:memory:<userId>:<id>`.

`userId` is **required, non-empty, and may not contain `:`** on every method — the only tenant boundary
for memory. **Derive it from a verified server-side auth source** (Clerk, Auth.js/NextAuth, Supabase
Auth, Auth0, …) — never a client-supplied value.

</details>

<details>
<summary>Carrying your own indexed fields (<code>metadataSchema</code>)</summary>

By default a memory carries `text` and `userId` as its indexed fields. Declare a `metadataSchema` and
each record can carry more — and, crucially, be **filtered** on them:

```ts
import { s } from "@upstash/redis";

const memory = new AgentMemory({
  redis,
  prefix: "myapp:memory", // ← its own prefix. See the warning below.
  metadataSchema: {
    source: s.string().noTokenize(),
    deleted: s.boolean(),
  },
});

await memory.add({
  text: "The user commutes by folding bike",
  userId: "user-123",
  metadata: { source: "agent", deleted: false },
});

// Retrieve one kind without the other competing for the same topK.
const facts = await memory.recall({
  query: "how does the user travel?",
  userId: "user-123",
  filter: { source: { $eq: "agent" } },
});

await memory.count({ userId: "user-123", filter: { deleted: { $eq: false } } });
```

Values are stored as **top-level** fields, because Redis Search indexes JSON by path — a nested
object would not be filterable. They come back on `recall`, `list` and `count` results as `metadata`.

The schema is the single source of truth for the types: `metadata` and every `filter` are derived
from it, so there is no second type to keep in sync and a mismatch is a compile error, not a silent
no-op at query time.

```ts
await memory.add({
  text: "…",
  userId: "user-123",
  metadata: { source: "agent", deleted: "false" },
  //                           ^ Type 'string' is not assignable to type 'boolean'
});

await memory.recall({ userId: "user-123", filter: { notAField: { $eq: 1 } } });
//                                                 ^ 'notAField' does not exist
```

To narrow a derived type — a `s.string()` field that only ever holds a few values, say — pass the
metadata type as a second argument. It is constrained to the schema, so the two cannot drift apart:

```ts
const schema = { source: s.string().noTokenize(), deleted: s.boolean() };
type Source = "agent" | "userMessage";

const memory = new AgentMemory<typeof schema, { source: Source; deleted: boolean }>({
  redis,
  prefix: "myapp:memory",
  metadataSchema: schema,
});
```

> **Give an extended store its own `prefix`.** A schema describes an index, and an index covers a
> keyspace. Upstash Search does not match a missing field against `{$eq: …}`, and it has no `$ne`, so
> there is no filter-level workaround: point a stricter schema at a keyspace that already holds
> records written without those fields and **those records become permanently unreachable** — still
> in Redis, never returned, no error. A separate prefix means a separate keyspace and index, so
> nothing written earlier is in scope.

Omit `metadataSchema` and this is exactly the store it always was: the same two indexed fields, the
same index, no re-index, existing records untouched.

</details>

## Search tools

Framework-agnostic `search` / `aggregate` / `count` tool **definitions** over an Upstash Redis Search
index. This is how you do **RAG**: index your own documents, then hand the agent these tools (there's
no dedicated RAG primitive). The descriptions are generated from your schema.

```ts
import { s } from "@upstash/redis";
import { createSearchToolDefs } from "@upstash/agentkit-sdk";

const defs = createSearchToolDefs({
  schema: s.object({ name: s.string(), age: s.number(), city: s.string().noTokenize() }),
  redis,
  indexName: "users",
});
// defs.search / defs.aggregate / defs.count — each { description, inputSchema, execute }
```

<details>
<summary>Options &amp; how the adapters use it</summary>

- **`schema`** _(required)_ — built with `s`.
- **`redis`** _(required)_ — the Upstash Redis client.
- `indexName` — defaults to `"agentkit:search"`.
- `prefix` — key prefix for indexed JSON docs (defaults to `"<indexName>:"`).
- `defaultLimit` — default page size for `search` (10).

Each def is `{ description, inputSchema, execute }`; the ai-sdk adapter wraps them with `tool()`, the
eve adapter with `defineTool()`. The index is created reactively on first use (no setup step). For RAG,
index your docs as JSON under one prefix and hand the agent these tools (typo-tolerant `$smart`
retrieval, BM25-ranked).

</details>

## Rate limiting

A configured [Upstash Ratelimit](https://github.com/upstash/ratelimit-js). Call `.limit(identifier)`
before doing work and short-circuit when over the limit.

```ts
import { createRateLimit, Ratelimit } from "@upstash/agentkit-sdk";

const ratelimit = createRateLimit({ redis, limiter: Ratelimit.slidingWindow(20, "1 m") });

const { success } = await ratelimit.limit("user-123");
if (!success) throw new Error("rate limited");
```

<details>
<summary>Options</summary>

- **`limiter`** _(required)_ — e.g. `Ratelimit.slidingWindow(20, "1 m")` or `fixedWindow(...)`.
- `redis` — the Upstash Redis client backing the limiter; defaults to `Redis.fromEnv()`.
- `prefix` — base key prefix; keys are `<prefix>:<identifier>` (default `agentkit:rateLimit`).

There is no model wrapper; pass a per-user `identifier` to `.limit()` to throttle per user.

</details>

## Tool cache

Memoize deterministic tool results in Redis, keyed by user, then tool, then a hash of the arguments.

```ts
// `wrap` returns a memoized version of your execute, keyed by userId + "getWeather" + the args hash.
const getWeather = cache.wrap("user-123", "getWeather", (args) => fetchWeather(args));
```

<details>
<summary>Config, the low-level API &amp; the key parts</summary>

```ts
new ToolCache({
  redis,
  prefix: "agentkit:toolCache", // optional: base key prefix
  ttlSeconds: 600, // optional: default TTL (default: no expiry)
});
```

`wrap(userId, toolName, execute, { ttlSeconds? })` is the high-level helper; `get` / `set` /
`invalidate` are the low-level API. Keys are `agentkit:toolCache:<userId>:<toolName>:<hash>`.

`userId` and `toolName` are both **required, non-empty, and may not contain `:`** (all methods throw
otherwise). The entry is scoped to the user first, so one user's cached result is never served to
another — provided `userId` comes from a verified auth source, not a client-supplied value.

</details>

## Advanced — the raw search index

The search-backed features expose their Redis Search index handle (`describe`, `count`, `waitIndexing`,
`drop`):

```ts
await memory.searchIndex.waitIndexing();
const info = await memory.searchIndex.describe();
```

## Telemetry

The SDK reports its name and version to Upstash as a header on the requests made by the redis client
you provide, so we know which SDK versions are in use. No personal data, keys or identifiers are
collected. The header looks like `@upstash/redis@1.38.0,@upstash/agentkit-sdk@0.2.0`.

Opt out with `enableTelemetry: false` on any feature:

```ts
const memory = new AgentMemory({ redis, enableTelemetry: false });
```

or by setting the `UPSTASH_DISABLE_TELEMETRY` environment variable. Disabling telemetry on the redis
client itself also disables it here.

## Testing

Tested against a **real Upstash Redis** instance (no Redis mock); only LLM calls are mocked. Set
`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (suites skip when absent). Each suite uses a
unique key prefix and cleans up afterwards.

## Upgrading from full-text memory recall

0.9 and earlier indexed `AgentMemory`'s `text` as a full-text field and gave `AgentMemory` and
`ChatHistory` separate indexes. `text` is now a hybrid field, and with default settings both share one
index, `agentkit`. Keys and documents are unchanged; only search indexes change:

- **Default settings:** `agentkit_memory` and `agentkit_chat` are unused; drop them when convenient. On
  a database with one index slot (Free plan), reads fail with `the database has no index slots left`
  until you run `SEARCH.DROP agentkit_memory` and `SEARCH.DROP agentkit_chat`.
- **`AgentMemory` with its own `prefix`, `indexName` or `metadataSchema`:** the first read fails with
  `exists with a different definition`; run `SEARCH.DROP <index>` with the index it names.
- **`ChatHistory` with its own `prefix` or `indexName`, and `createSearchTools`:** unchanged.

Dropping an index keeps its documents: the next read creates the new index and indexes them again, and
an instance that hit the error retries on that read. Drop old indexes once every deployment runs the
new version, or an old instance recreates its index. `minScore` now switches recall to keyword only,
above that BM25 floor; remove it for hybrid recall.

## License

MIT
