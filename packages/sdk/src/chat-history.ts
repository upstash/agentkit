import { s } from "@upstash/redis";
import type { InferFilterFromSchema, Redis } from "@upstash/redis";
import { ReactiveSearchIndex } from "./reactive-index.js";
import { createScriptRunner, lua, type ScriptRunner } from "./scripts.js";
import {
  SHARED_CHAT_PREFIX,
  IS_CHAT,
  SHARED_INDEX_NAME,
  SHARED_PREFIXES,
  SharedSchema,
} from "./shared-index.js";
import { addTelemetry } from "./telemetry.js";
import { now } from "./utils.js";

/**
 * Reject an empty/missing id, or one containing the `:` key separator. `userId` and `sessionId` are
 * the only tenant boundary, so a blank one would silently mis-scope a chat (or, for `userId`, let any
 * caller read/overwrite another user's chat). Keys are `<prefix>:<userId>:<sessionId>` and the
 * direct-key reads (`getChat`/`deleteChat`/`saveChat`) trust that structure, so a `:` in either id
 * would let `"a"` + sessionId `"b:c"` collide with user `"a:b"` + sessionId `"c"` and reach the other
 * user's chat. Forbidding `:` in both keeps the boundary unambiguous.
 */
function assertId(value: string | undefined, name: string): asserts value is string {
  if (value === undefined || value === "") {
    throw new Error(`ChatHistory: \`${name}\` is required and must be a non-empty string.`);
  }
  if (value.includes(":")) {
    throw new Error(`ChatHistory: \`${name}\` must not contain ':' (it is the key separator).`);
  }
}

/** Lightweight summary of a chat, returned by list/search (no raw messages). */
export interface ChatSummary {
  /** The chat/session id (the AI SDK `useChat` id, or an auto-generated one). */
  sessionId: string;
  /** The user/owner this chat belongs to. */
  userId: string;
  /** Human-readable title (e.g. derived from the first user message). */
  title?: string;
  createdAt: number;
  updatedAt: number;
  /** Number of stored messages. */
  messageCount: number;
}

/** A full chat record: its summary plus the raw stored messages. */
export interface ChatRecord<TMessage = unknown> extends ChatSummary {
  /** The raw transcript exactly as the framework needs it (e.g. AI SDK `UIMessage[]`). Not indexed. */
  messages: TMessage[];
}

/** A search hit: a chat summary plus its BM25 relevance score. */
export interface ChatSearchHit extends ChatSummary {
  score: number;
}

/** Merged, searchable text pulled out of a message list. */
export interface ExtractedText {
  userMessages: string;
  modelMessages: string;
}

export interface ChatHistoryConfig<TMessage = unknown> {
  /** The Upstash Redis client. The search index is created and managed internally. */
  redis: Redis;
  /**
   * Base key prefix for stored chats. Defaults to `agentkit:chat`, in the `agentkit` index it shares
   * with `AgentMemory`. Set it (or `indexName`) to give the store its own index over `<prefix>:`.
   */
  prefix?: string;
  /** Redis Search index name for a store with its own index. Defaults to the (identifier-safe) `prefix`. */
  indexName?: string;
  /** Optional TTL (seconds) per chat. The search index self-syncs when a chat key expires. Omit for no expiry. */
  ttlSeconds?: number;
  /**
   * Merge messages into the two indexed text fields. The default handles the `UIMessage`/`EveMessage`
   * convention (`{ role, parts: [{ type: "text", text }] }`), so adapters rarely override it.
   */
  extractText?: (messages: TMessage[]) => ExtractedText;
  /**
   * Report the sdk name + version to Upstash as a header on the requests made by your redis client.
   * Can also be disabled with the `UPSTASH_DISABLE_TELEMETRY` env var. Defaults to `true`.
   */
  enableTelemetry?: boolean;
  /**
   * Send `appendMessages`' script with the Upstash-only `script_name` and `allow-key-locking` flags.
   * Unset: send them, and drop them if the server rejects them. `false`: never send them.
   */
  enableUpstashScriptFlags?: boolean;
}

/**
 * Appends messages to an existing chat in place, so a write costs the new messages instead of the
 * whole transcript. Returns 0 without writing when the chat doesn't exist, so the caller saves it.
 * ARGV: updatedAt, then for userMessages and modelMessages the new text as a JSON string alone and
 * with a leading "\n" (both empty when that side has no text), then a title as a JSON string set
 * only when the chat has none (empty for no title), then one JSON value per message.
 * The Python `ChatHistory.append_messages` script, plus the title.
 */
const APPEND_SCRIPT = lua(
  "chat_append",
  `local key = KEYS[1]
if redis.call('EXISTS', key) == 0 then return 0 end
local kind = redis.call('JSON.TYPE', key, '$.messages')
if type(kind) ~= 'table' or kind[1] ~= 'array' then return 0 end
local function add_text(path, alone, joined)
  if alone == '' then return end
  local len = redis.call('JSON.STRLEN', key, path)
  if type(len) == 'table' and type(len[1]) == 'number' then
    if len[1] > 0 then
      redis.call('JSON.STRAPPEND', key, path, joined)
    else
      redis.call('JSON.STRAPPEND', key, path, alone)
    end
  else
    redis.call('JSON.SET', key, path, alone)
  end
end
add_text('$.userMessages', ARGV[2], ARGV[3])
add_text('$.modelMessages', ARGV[4], ARGV[5])
if ARGV[6] ~= '' then
  redis.call('JSON.SET', key, '$.title', ARGV[6], 'NX')
end
if #ARGV > 6 then
  redis.call('JSON.ARRAPPEND', key, '$.messages', unpack(ARGV, 7))
end
redis.call('JSON.SET', key, '$.updatedAt', ARGV[1])
return 1`,
);

interface ChatDoc<TMessage> {
  /** `"chat"` in the shared index, so memory queries can leave chats out. */
  kind?: "chat";
  userId: string;
  sessionId: string;
  /** Indexed: all user-message text, merged. */
  userMessages: string;
  /** Indexed: all assistant/model-message text, merged. */
  modelMessages: string;
  /** Not indexed: the raw transcript. */
  messages: TMessage[];
  title?: string;
  createdAt: number;
  updatedAt: number;
}

type TextLike = { role?: string; parts?: { type?: string; text?: string }[]; content?: unknown };

/** Pull the plain text out of one `UIMessage`/`EveMessage`-shaped message. */
function messageText(message: TextLike): string {
  if (Array.isArray(message.parts)) {
    return message.parts
      .filter((p) => p && p.type === "text" && typeof p.text === "string")
      .map((p) => p.text as string)
      .join(" ")
      .trim();
  }
  return typeof message.content === "string" ? message.content.trim() : "";
}

/** Default text extractor: merge user-role text and assistant/model-role text into two strings. */
function defaultExtract(messages: unknown[]): ExtractedText {
  const user: string[] = [];
  const model: string[] = [];
  for (const m of messages as TextLike[]) {
    const text = messageText(m);
    if (!text) continue;
    if (m.role === "user") user.push(text);
    else if (m.role === "assistant" || m.role === "model") model.push(text);
  }
  return { userMessages: user.join("\n"), modelMessages: model.join("\n") };
}

const ChatHistorySchema = s.object({
  userId: s.string().noTokenize(),
  sessionId: s.string().noTokenize(),
  userMessages: s.string(),
  modelMessages: s.string(),
});

/**
 * Durable chat history backed by **Upstash Redis Search** — the source of truth for a conversation's
 * transcript, framework-agnostic and generic over the message type `TMessage` (the AI SDK adapter
 * specializes it to `UIMessage`, eve to `EveMessage`).
 *
 * Each chat is one JSON doc at `agentkit:chat:<userId>:<sessionId>` — keyed per user, so two users
 * can never collide on a `sessionId`. By default it lives in the `agentkit` index shared with
 * `AgentMemory`. The indexed fields are `userId` + `sessionId` (exact-match filters) and
 * `userMessages` + `modelMessages` (fuzzy `$smart` text). The raw `messages` array rides
 * along in the same doc but is **not** indexed. So you can filter by `userId` to list a user's chats,
 * and `$smart`-search within what the user or the model said.
 */
export class ChatHistory<TMessage = unknown> {
  private redis: Redis;
  private keyPrefix: string;
  private index: ReactiveSearchIndex<typeof ChatHistorySchema>;
  private ttlSeconds?: number;
  private extract: (messages: TMessage[]) => ExtractedText;
  /** In the shared index, chats are told apart from memories by `sessionId` ({@link IS_CHAT}). */
  private shared: boolean;
  private runScript: ScriptRunner;

  constructor(config: ChatHistoryConfig<TMessage>) {
    this.redis = config.redis;
    addTelemetry(config.redis, { enabled: config.enableTelemetry });
    this.shared = config.prefix === undefined && config.indexName === undefined;
    const prefix = config.prefix ?? SHARED_CHAT_PREFIX;
    this.keyPrefix = `${prefix}:`;
    this.index = new ReactiveSearchIndex({
      createFirst: true,
      redis: this.redis,
      // Index names must be identifier-safe; the key prefix keeps the human-readable base prefix.
      indexName: this.shared
        ? SHARED_INDEX_NAME
        : (config.indexName ?? prefix.replace(/[^a-zA-Z0-9_]/g, "_")),
      prefix: this.shared ? SHARED_PREFIXES : this.keyPrefix,
      schema: this.shared
        ? (SharedSchema as unknown as typeof ChatHistorySchema)
        : ChatHistorySchema,
      ...(config.enableTelemetry !== undefined ? { enableTelemetry: config.enableTelemetry } : {}),
    });
    this.ttlSeconds = config.ttlSeconds;
    this.extract = config.extractText ?? (defaultExtract as (m: TMessage[]) => ExtractedText);
    this.runScript = createScriptRunner(this.redis, {
      prefix: "agentkit-sdk-js",
      ...(config.enableUpstashScriptFlags !== undefined
        ? { enableUpstashScriptFlags: config.enableUpstashScriptFlags }
        : {}),
    });
  }

  /** The underlying (reactive) Upstash Redis Search index handle. */
  get searchIndex() {
    return this.index;
  }

  /**
   * Per-user key: each user has its own keyspace, so two users can never collide on a `sessionId` and
   * one user's write can't reach another's chat. The `userId` is the tenant boundary, structurally.
   */
  private keyFor(userId: string, sessionId: string): string {
    return `${this.keyPrefix}${userId}:${sessionId}`;
  }

  private toSummary(doc: ChatDoc<TMessage>): ChatSummary {
    return {
      sessionId: doc.sessionId,
      userId: doc.userId,
      ...(doc.title !== undefined ? { title: doc.title } : {}),
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      messageCount: Array.isArray(doc.messages) ? doc.messages.length : 0,
    };
  }

  private toRecord(doc: ChatDoc<TMessage>): ChatRecord<TMessage> {
    return {
      ...this.toSummary(doc),
      messages: doc.messages ?? [],
    };
  }

  /**
   * Persist a chat by **replacing** its whole message array with the one you pass — `saveChat` is an
   * overwrite, not an append, so hand it the complete transcript (there's no delta to merge). Upserts
   * the chat if new, re-derives the searchable text, and bumps `updatedAt`. `sessionId` is the AI SDK
   * `useChat` id (or any stable id you choose). Typically you call this server-side once a turn
   * finishes (e.g. the AI SDK route's `onFinish`), with the full request + reply message list.
   *
   * The chat lives under a per-user key (`<prefix>:<userId>:<sessionId>`), so a write only ever
   * touches **this** user's chat — another user reusing the same `sessionId` has a separate chat.
   */
  async saveChat(params: {
    /** The chat owner. Must be unique per user (it's the tenant boundary). Required, non-empty. */
    userId: string;
    /** The chat/session id (the AI SDK `useChat` id, or any stable id). Required, non-empty. */
    sessionId: string;
    /** The full transcript (the whole conversation — there is no delta merge). */
    messages: TMessage[];
    title?: string;
  }): Promise<ChatRecord<TMessage>> {
    const { userId, sessionId, messages } = params;
    assertId(userId, "userId");
    assertId(sessionId, "sessionId");
    // Writes go straight to Redis — no index needed; the index is provisioned on the first read.
    const existing = await this.getDoc(userId, sessionId);
    const ts = now();
    const { userMessages, modelMessages } = this.extract(messages);
    const doc: ChatDoc<TMessage> = {
      ...(this.shared ? { kind: "chat" as const } : {}),
      userId,
      sessionId,
      userMessages,
      modelMessages,
      messages,
      createdAt: existing?.createdAt ?? ts,
      updatedAt: ts,
      ...((params.title ?? existing?.title) ? { title: params.title ?? existing?.title } : {}),
    };
    await this.redis.json.set(this.keyFor(userId, sessionId), "$", doc as never);
    if (this.ttlSeconds !== undefined)
      await this.redis.expire(this.keyFor(userId, sessionId), this.ttlSeconds);
    return this.toRecord(doc);
  }

  /**
   * Append messages to an existing chat in place, in one atomic script. Only the new messages and
   * their text are sent, so a write doesn't grow with the session the way `saveChat` does. The
   * stored chat ends up as `saveChat` with the whole transcript would leave it. `extractText` is
   * called with the appended messages only. `title` is set only when the chat has none yet.
   *
   * Returns `false` without writing when the chat doesn't exist yet: create it with `saveChat`.
   */
  async appendMessages(params: {
    userId: string;
    sessionId: string;
    messages: TMessage[];
    title?: string;
  }): Promise<boolean> {
    const { userId, sessionId, messages } = params;
    assertId(userId, "userId");
    assertId(sessionId, "sessionId");
    const text = this.extract(messages);
    const encoded = (value: string) =>
      value ? [JSON.stringify(value), JSON.stringify(`\n${value}`)] : ["", ""];
    const key = this.keyFor(userId, sessionId);
    const appended = await this.runScript<number>(
      APPEND_SCRIPT,
      [key],
      [
        String(now()),
        ...encoded(text.userMessages),
        ...encoded(text.modelMessages),
        params.title ? JSON.stringify(params.title) : "",
        ...messages.map((message) => JSON.stringify(message)),
      ],
    );
    if (appended !== 1) return false;
    if (this.ttlSeconds !== undefined) await this.redis.expire(key, this.ttlSeconds);
    return true;
  }

  private async getDoc(userId: string, sessionId: string): Promise<ChatDoc<TMessage> | null> {
    const doc = await this.redis.json.get<ChatDoc<TMessage>[]>(this.keyFor(userId, sessionId), "$");
    return Array.isArray(doc) ? (doc[0] ?? null) : ((doc as ChatDoc<TMessage> | null) ?? null);
  }

  /** Fetch a single chat (full transcript), or `null` if this user has no chat with that `sessionId`. */
  async getChat(params: {
    userId: string;
    sessionId: string;
  }): Promise<ChatRecord<TMessage> | null> {
    const { userId, sessionId } = params;
    assertId(userId, "userId");
    assertId(sessionId, "sessionId");
    const doc = await this.getDoc(userId, sessionId);
    return doc ? this.toRecord(doc) : null;
  }

  /**
   * Run a filtered query (the index is provisioned reactively on first read) and return its rows. The
   * typed index narrows `data` to the indexed schema fields, but at runtime `query` returns the **full
   * stored JSON** as `data` (verified against live Redis). This one cast bridges that — everywhere
   * else `r.data` is a fully-typed {@link ChatDoc}.
   */
  private async queryChats(
    filter: InferFilterFromSchema<typeof ChatHistorySchema>,
    limit?: number,
  ): Promise<{ score: number; data: ChatDoc<TMessage> }[]> {
    // In the shared index, a user's memories match a `userId` filter too.
    const scoped = this.shared ? ({ $and: [IS_CHAT, filter] } as typeof filter) : filter;
    return this.index.query({
      filter: scoped,
      ...(limit !== undefined ? { limit } : {}),
    }) as unknown as Promise<{ score: number; data: ChatDoc<TMessage> }[]>;
  }

  /** List a user's chats (summaries only), newest-updated first. Filters the index by `userId`. */
  async listChats(params: { userId: string; limit?: number }): Promise<ChatSummary[]> {
    const { userId } = params;
    assertId(userId, "userId");
    const rows = await this.queryChats({ userId: { $eq: userId } }, params.limit);
    const summaries = rows.map((r) => this.toSummary(r.data));
    summaries.sort((a, b) => b.updatedAt - a.updatedAt);
    return summaries;
  }

  /**
   * Fuzzily search a user's chats by what was said. `target` picks which side to match: `"user"`,
   * `"model"`, or `"both"` (default). Returns summaries with BM25 scores, most relevant first.
   */
  async searchChats(params: {
    userId: string;
    query: string;
    limit?: number;
    minScore?: number;
    target?: "user" | "model" | "both";
  }): Promise<ChatSearchHit[]> {
    const { userId, query } = params;
    assertId(userId, "userId");
    const target = params.target ?? "both";
    const userClause = { userId: { $eq: userId } };
    const filter: InferFilterFromSchema<typeof ChatHistorySchema> =
      target === "user"
        ? { $and: [userClause, { userMessages: { $smart: query } }] }
        : target === "model"
          ? { $and: [userClause, { modelMessages: { $smart: query } }] }
          : {
              $and: [
                userClause,
                {
                  $or: [{ userMessages: { $smart: query } }, { modelMessages: { $smart: query } }],
                },
              ],
            };
    const rows = await this.queryChats(filter, params.limit);
    const minScore = params.minScore ?? 0;
    return rows
      .filter((r) => r.score >= minScore)
      .map((r) => ({ ...this.toSummary(r.data), score: r.score }));
  }

  /** Delete this user's chat (also removes it from the index). No-op if it doesn't exist. */
  async deleteChat(params: { userId: string; sessionId: string }): Promise<void> {
    const { userId, sessionId } = params;
    assertId(userId, "userId");
    assertId(sessionId, "sessionId");
    await this.redis.del(this.keyFor(userId, sessionId));
  }
}
