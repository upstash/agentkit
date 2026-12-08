---
"@upstash/agentkit-sdk": minor
---

Add `ChatHistory.appendMessages`, which appends messages to a saved chat in place in one request, so a write costs the new messages instead of the whole transcript. It returns `false` without writing when the chat doesn't exist yet. An optional `title` is set only when the chat has none. `ChatHistory` also takes `enableUpstashScriptFlags`. `saveChat` is unchanged.
