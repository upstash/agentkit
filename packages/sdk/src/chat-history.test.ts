import { afterAll, describe, expect, it } from "vitest";
import { ChatHistory } from "./chat-history.js";
import { cleanupKeys, hasRedisCreds, testRedis, uniquePrefix } from "./test-support.js";

interface Msg {
  id: string;
  role: "user" | "assistant";
  parts: { type: "text"; text: string }[];
}

const msg = (id: string, role: Msg["role"], text: string): Msg => ({
  id,
  role,
  parts: [{ type: "text", text }],
});

/**
 * Re-run `read` until `ready` holds (or the deadline passes) and return the last value, so a caller
 * asserting on search results doesn't race Upstash's asynchronous indexing. `waitIndexing()` is not
 * a hard barrier for a doc written moments earlier. On a genuine breakage the predicate never holds
 * and the caller's own `expect` still reports the original failure.
 */
async function pollUntil<T>(read: () => Promise<T>, ready: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 8_000; // well inside vitest's 30s testTimeout
  let value = await read();
  while (!ready(value) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    value = await read();
  }
  return value;
}

describe.skipIf(!hasRedisCreds)("ChatHistory (live Redis Search)", () => {
  const redis = testRedis();
  const history = new ChatHistory<Msg>({ redis, prefix: uniquePrefix("chat") });
  const user = "user-1";

  afterAll(async () => {
    await history.searchIndex.drop().catch(() => {});
  });

  it("saves the full transcript and fetches it back by id", async () => {
    await history.saveChat({
      userId: user,
      sessionId: "c1",
      messages: [msg("m1", "user", "hi"), msg("m2", "assistant", "hello")],
      title: "First chat",
    });
    const got = await history.getChat({ userId: user, sessionId: "c1" });
    expect(got?.title).toBe("First chat");
    expect(got?.messages).toHaveLength(2);
    expect(got?.messageCount).toBe(2);

    // Overwrite with the whole conversation again (no delta merge).
    await history.saveChat({
      userId: user,
      sessionId: "c1",
      messages: [
        msg("m1", "user", "hi"),
        msg("m2", "assistant", "hello"),
        msg("m3", "user", "bye"),
      ],
    });
    expect((await history.getChat({ userId: user, sessionId: "c1" }))?.messages).toHaveLength(3);
    // Title is preserved across overwrites.
    expect((await history.getChat({ userId: user, sessionId: "c1" }))?.title).toBe("First chat");
  });

  it("isolates chats by user", async () => {
    expect(await history.getChat({ userId: "someone-else", sessionId: "c1" })).toBeNull();
  });

  // Chats are keyed per user (`<prefix>:<userId>:<sessionId>`), so a second user reusing the same
  // sessionId gets their OWN separate chat and can't read or clobber another user's.
  it("scopes chats per user — same sessionId, different user, is a separate chat", async () => {
    await history.saveChat({
      userId: "other-user",
      sessionId: "c1", // same sessionId as user-1's chat above
      messages: [msg("x", "user", "this is mine")],
    });

    // user-1's transcript is untouched...
    const mine = await history.getChat({ userId: user, sessionId: "c1" });
    expect(mine?.messages).toHaveLength(3);
    expect(mine?.userId).toBe(user);

    // ...and the other user sees only their own one-message chat.
    const theirs = await history.getChat({ userId: "other-user", sessionId: "c1" });
    expect(theirs?.messages).toHaveLength(1);
    expect(theirs?.userId).toBe("other-user");

    await history.deleteChat({ userId: "other-user", sessionId: "c1" }); // cleanup
  });

  // userId / sessionId are the tenant boundary — an empty/missing one must throw, never silently
  // mis-scope (these are validated before any Redis call, so they work without an index).
  it("throws on empty or missing userId / sessionId", async () => {
    await expect(history.saveChat({ userId: "", sessionId: "x", messages: [] })).rejects.toThrow(
      /userId/,
    );
    await expect(history.saveChat({ userId: user, sessionId: "", messages: [] })).rejects.toThrow(
      /sessionId/,
    );
    await expect(
      history.getChat({ userId: undefined as unknown as string, sessionId: "x" }),
    ).rejects.toThrow(/userId/);
    await expect(history.deleteChat({ userId: user, sessionId: "" })).rejects.toThrow(/sessionId/);
    await expect(history.listChats({ userId: "" })).rejects.toThrow(/userId/);
    await expect(history.searchChats({ userId: "", query: "hi" })).rejects.toThrow(/userId/);
  });

  // A ':' in userId or sessionId would let `<userId>:<sessionId>` keys collide across users, so both
  // are rejected up front (e.g. user "a" + session "b:c" must not reach user "a:b" + session "c").
  it("throws on a ':' in userId or sessionId", async () => {
    await expect(history.saveChat({ userId: "a:b", sessionId: "x", messages: [] })).rejects.toThrow(
      /userId.*':'/,
    );
    await expect(history.getChat({ userId: "a:b", sessionId: "x" })).rejects.toThrow(/userId.*':'/);
    await expect(history.getChat({ userId: user, sessionId: "b:c" })).rejects.toThrow(
      /sessionId.*':'/,
    );
    await expect(history.deleteChat({ userId: user, sessionId: "b:c" })).rejects.toThrow(
      /sessionId.*':'/,
    );
    await expect(history.listChats({ userId: "a:b" })).rejects.toThrow(/userId.*':'/);
  });

  it("lists a user's chats (filtered by userId in the index)", async () => {
    // The index is created lazily by the first search read. A doc written while it does not exist
    // yet can be missed by the create-time backfill *permanently* — verified against live Redis:
    // c2 never became visible, even after 25s of polling. So force the index to exist first (this
    // read is itself the reactive create); writes after that are indexed incrementally. c1, written
    // several tests ago, has long settled and is picked up by the backfill.
    await history.listChats({ userId: "nobody" });

    await history.saveChat({
      userId: user,
      sessionId: "c2",
      messages: [msg("a", "user", "second chat")],
      title: "Second",
    });
    await history.searchIndex.waitIndexing();

    // ...and `waitIndexing()` still isn't a hard barrier, so read until both chats are visible
    // rather than asserting on the first response. The assertions below are unchanged.
    const list = await pollUntil(
      () => history.listChats({ userId: user }),
      (chats) => {
        const seen = chats.map((c) => c.sessionId);
        return seen.includes("c1") && seen.includes("c2");
      },
    );
    const ids = list.map((c) => c.sessionId);
    expect(ids).toContain("c1");
    expect(ids).toContain("c2");
    expect(list[0]).not.toHaveProperty("messages");

    expect(await history.listChats({ userId: "nobody" })).toHaveLength(0);
  });

  it("fuzzily searches user/model messages", async () => {
    await history.saveChat({
      userId: user,
      sessionId: "c3",
      messages: [
        msg("u", "user", "How do I deploy to Vercel?"),
        msg("a", "assistant", "Use the dashboard or the CLI to ship your project."),
      ],
    });
    await history.searchIndex.waitIndexing();

    // typo-tolerant match on the user side
    const userHits = await history.searchChats({
      userId: user,
      query: "deploi vercel",
      target: "user",
    });
    expect(userHits.some((h) => h.sessionId === "c3")).toBe(true);
    expect(userHits[0]?.score).toBeGreaterThan(0);

    // match on the model side
    const modelHits = await history.searchChats({
      userId: user,
      query: "ship project",
      target: "model",
    });
    expect(modelHits.some((h) => h.sessionId === "c3")).toBe(true);

    // scoped to the user — another user sees nothing
    expect(await history.searchChats({ userId: "nobody", query: "vercel" })).toHaveLength(0);
  });

  it("appendMessages returns false and writes nothing when the chat doesn't exist", async () => {
    const appended = await history.appendMessages({
      userId: user,
      sessionId: "missing",
      messages: [msg("u", "user", "hello")],
    });
    expect(appended).toBe(false);
    expect(await history.getChat({ userId: user, sessionId: "missing" })).toBeNull();
    await expect(
      history.appendMessages({ userId: "a:b", sessionId: "x", messages: [] }),
    ).rejects.toThrow(/userId.*':'/);
  });

  it("appendMessages sets a title only when the chat has none", async () => {
    const append = (text: string, title: string) =>
      history.appendMessages({
        userId: user,
        sessionId: "titled",
        messages: [msg(text, "user", text)],
        title,
      });
    await history.saveChat({ userId: user, sessionId: "titled", messages: [] });
    expect(await append("a", "First")).toBe(true);
    expect(await append("b", "Second")).toBe(true);
    const chat = await history.getChat({ userId: user, sessionId: "titled" });
    expect(chat?.title).toBe("First");
    expect(chat?.messageCount).toBe(2);
    await history.deleteChat({ userId: user, sessionId: "titled" });
  });

  it("appendMessages leaves the same document as saveChat with the whole transcript", async () => {
    // Separate prefix: these docs are compared raw and never searched.
    const prefix = uniquePrefix("chat-append");
    const raw = new ChatHistory<Msg>({ redis, prefix, ttlSeconds: 600 });
    const transcript = [
      msg("1", "user", "first question"),
      msg("2", "assistant", ""), // no text: adds a message but no search text
      msg("3", "assistant", "first answer"),
      msg("4", "user", "second question"),
      msg("5", "assistant", "second answer"),
    ];
    await raw.saveChat({ userId: user, sessionId: "whole", messages: transcript, title: "T" });
    await raw.saveChat({
      userId: user,
      sessionId: "appended",
      messages: transcript.slice(0, 1),
      title: "T",
    });
    for (const m of transcript.slice(1, 3)) {
      expect(await raw.appendMessages({ userId: user, sessionId: "appended", messages: [m] })).toBe(
        true,
      );
    }
    expect(
      await raw.appendMessages({
        userId: user,
        sessionId: "appended",
        messages: transcript.slice(3),
      }),
    ).toBe(true);

    const read = async (sessionId: string) => {
      const docs = await redis.json.get<Record<string, unknown>[]>(
        `${prefix}:${user}:${sessionId}`,
        "$",
      );
      const { createdAt: _c, updatedAt: _u, sessionId: _s, ...rest } = docs![0]!;
      return rest;
    };
    expect(await read("appended")).toEqual(await read("whole"));
    expect(await redis.ttl(`${prefix}:${user}:appended`)).toBeGreaterThan(0);
    await cleanupKeys(redis, prefix);
  });

  it("finds text added by appendMessages", async () => {
    await history.saveChat({
      userId: user,
      sessionId: "c4",
      messages: [msg("u", "user", "Tell me about pelicans")],
    });
    await history.appendMessages({
      userId: user,
      sessionId: "c4",
      messages: [msg("a", "assistant", "Flamingos are pink."), msg("u2", "user", "And narwhals?")],
    });
    await history.searchIndex.waitIndexing();

    for (const [query, target] of [
      ["flamingos", "model"],
      ["narwhals", "user"],
      ["pelicans", "user"],
    ] as const) {
      const hits = await pollUntil(
        () => history.searchChats({ userId: user, query, target }),
        (found) => found.some((h) => h.sessionId === "c4"),
      );
      expect(hits.some((h) => h.sessionId === "c4")).toBe(true);
    }
    const chat = await history.getChat({ userId: user, sessionId: "c4" });
    expect(chat?.messages.map((m) => m.id)).toEqual(["u", "a", "u2"]);
  });

  it("deletes a chat (and drops it from the index)", async () => {
    await history.saveChat({
      userId: user,
      sessionId: "gone",
      messages: [msg("u", "user", "delete me")],
    });
    await history.deleteChat({ userId: user, sessionId: "gone" });
    expect(await history.getChat({ userId: user, sessionId: "gone" })).toBeNull();
    await history.searchIndex.waitIndexing();
    expect(
      (await history.listChats({ userId: user })).find((c) => c.sessionId === "gone"),
    ).toBeUndefined();
  });

  it("recovers when the index is missing (reactive create + retry)", async () => {
    // Drop the index out from under us; the next read must recreate it and still return data.
    await history.searchIndex.drop().catch(() => {});
    const list = await history.listChats({ userId: user });
    expect(list.length).toBeGreaterThan(0);
  });
});
