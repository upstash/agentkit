import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { Redis } from "@upstash/redis";
import type * as Runtime from "../extension/lib/runtime";
import type { SessionRef } from "../extension/lib/session";

const hasRedisCreds = Boolean(
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN,
);

/** Binds mount config the way eve does (see telemetry.test.ts). */
const EXT_CONFIG_SCOPE = Symbol.for("eve.ext-config-scope");

describe.skipIf(!hasRedisCreds)("chat_history capture (live Redis)", () => {
  const prefix = `test:eve-ext-chat:${randomUUID().slice(0, 8)}`;
  const ctx = { session: { id: "s1", auth: {} } } as unknown as SessionRef;
  let redis: Redis;
  let runtime: typeof Runtime;

  beforeAll(async () => {
    redis = Redis.fromEnv({ enableAutoPipelining: false });
    (globalThis as Record<symbol, unknown>)[EXT_CONFIG_SCOPE] = "agentkit";
    const mount = (await import("../extension/extension")).default;
    mount({ userId: "user-1", redis, chatHistory: { prefix } });
    (globalThis as Record<symbol, unknown>)[EXT_CONFIG_SCOPE] = undefined;
    runtime = await import("../extension/lib/runtime");
  });

  afterAll(async () => {
    await redis.del(`${prefix}:user-1:s1`, `${prefix}:user-1:s2`);
  });

  test("titles a session from its first user message when the assistant spoke first", async () => {
    const s2 = { session: { id: "s2", auth: {} } } as unknown as SessionRef;
    await runtime.appendChatMessage(s2, "assistant", "Hi! Where would you like to go?");
    await runtime.appendChatMessage(s2, "user", "Plan a trip to Rome");
    await runtime.appendChatMessage(s2, "assistant", "Rome it is.");
    await runtime.appendChatMessage(s2, "user", "Add Florence too");
    const chat = await runtime.requireChatHistory().getChat({ userId: "user-1", sessionId: "s2" });
    expect(chat?.title).toBe("Plan a trip to Rome");
    expect(chat?.messageCount).toBe(4);
  });

  test("appends each message in one request after the first", async () => {
    await runtime.appendChatMessage(ctx, "user", "What do pelicans eat?");

    const realFetch = globalThis.fetch;
    let requests = 0;
    globalThis.fetch = ((...args: Parameters<typeof fetch>) => {
      requests += 1;
      return realFetch(...args);
    }) as typeof fetch;
    try {
      await runtime.appendChatMessage(ctx, "assistant", "Mostly fish.");
      expect(requests).toBe(1);
      await runtime.appendChatMessage(ctx, "user", "And flamingos?");
      expect(requests).toBe(2);
    } finally {
      globalThis.fetch = realFetch;
    }

    const chat = await runtime.requireChatHistory().getChat({ userId: "user-1", sessionId: "s1" });
    expect(chat?.title).toBe("What do pelicans eat?");
    expect(chat?.messages.map((m) => [m.role, m.content])).toEqual([
      ["user", "What do pelicans eat?"],
      ["assistant", "Mostly fish."],
      ["user", "And flamingos?"],
    ]);
    const [text] = (await redis.json.get<{ userMessages: string; modelMessages: string }[]>(
      `${prefix}:user-1:s1`,
      "$",
    )) as { userMessages: string; modelMessages: string }[];
    expect(text).toMatchObject({
      userMessages: "What do pelicans eat?\nAnd flamingos?",
      modelMessages: "Mostly fish.",
    });
  });
});
