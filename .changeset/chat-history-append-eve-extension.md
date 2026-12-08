---
"@upstash/agentkit-eve-extension": patch
---

With `chatHistory` on, each message is now appended to the stored chat in one request instead of reading the whole transcript twice and writing it back, so traffic per message no longer grows with the session.
