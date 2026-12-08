#!/usr/bin/env node
// Deletes the Upstash Box boxes and snapshots one CI run created, and nothing else.
//
// Runs as the last step of the CI job (`if: always()`), so it also covers failed, timed-out and
// cancelled runs, whose test `finally` blocks may never have run.
//
// What "this run" means:
// - Boxes labelled `gh:<GITHUB_RUN_ID>`. examples/eve-demo/agent/sandbox/sandbox.ts adds that label
//   to every box it creates when GITHUB_RUN_ID is set (the eve-demo eval: its `prepare` box and its
//   session boxes).
// - Boxes with no `gh:` label, created since BOX_CLEANUP_SINCE (unix seconds, recorded at the start
//   of the job), whose names match what packages/eve/src/sandbox.ts gives a box: `eve-prep-<8 hex>`
//   and `eve-<16 hex>[-<6 hex>]`. These are the live tests in packages/eve/src/sandbox.test.ts,
//   which can't be labelled without changing published source. This rule can also match a box that
//   another job on the same Box account created in the same window, so the account should be
//   dedicated to CI.
// - Snapshots named `eve-*`, created since BOX_CLEANUP_SINCE, whose source box (`box_id`) is one of
//   the above. A deleted box keeps its name and labels, which is how the eve-demo `prepare` snapshot
//   is found after its temporary box is gone.
//
// Prints what it deletes, and exits 1 if a delete fails or something it selected is still there.
// Exits 0 with a message when UPSTASH_BOX_API_KEY is empty (fork PRs get no secrets).
//
// Usage: node scripts/ci-box-cleanup.mjs [--dry-run]
import { existsSync, readFileSync } from "node:fs";
import { URL } from "node:url";

const dryRun = process.argv.includes("--dry-run");
const apiKey = process.env.UPSTASH_BOX_API_KEY;
if (!apiKey) {
  console.log("No UPSTASH_BOX_API_KEY — nothing to clean up.");
  process.exit(0);
}
const runId = process.env.GITHUB_RUN_ID;
const since = Number(process.env.BOX_CLEANUP_SINCE);
if (!runId || !Number.isFinite(since) || since <= 0) {
  console.error("GITHUB_RUN_ID and BOX_CLEANUP_SINCE (unix seconds) must be set.");
  process.exit(1);
}
const runLabel = `gh:${runId}`;
const baseUrl = (process.env.UPSTASH_BOX_BASE_URL ?? "https://us-east-1.box.upstash.com").replace(
  /\/$/,
  "",
);

// @upstash/box is a devDependency of packages/eve, not of the workspace root, and ESM-only (so
// `require.resolve` can't find it): import its `exports["."].import` from packages/eve.
const boxDir = new URL("../packages/eve/node_modules/@upstash/box/", import.meta.url);
if (!existsSync(new URL("package.json", boxDir))) {
  console.log("@upstash/box is not installed (did the install step fail?) — nothing used Box.");
  process.exit(0);
}
const boxPkg = JSON.parse(readFileSync(new URL("package.json", boxDir), "utf8"));
const { Box } = await import(new URL(boxPkg.exports["."].import, boxDir).href);

/** The REST API, for what the SDK doesn't expose: the account's snapshots and deleted boxes. */
async function api(path) {
  const res = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${path}: HTTP ${res.status} ${await res.text()}`);
  return res.json();
}

const TEST_BOX_NAME = /^eve-(prep-[0-9a-f]{8}|[0-9a-f]{16}(-[0-9a-f]{6})?)$/;

/** Whether this run created `box` (a live or deleted box record). */
function ours(box) {
  const labels = box.labels ?? [];
  if (labels.includes(runLabel)) return true;
  if (labels.some((l) => l.startsWith("gh:"))) return false; // another run's
  return box.created_at >= since && TEST_BOX_NAME.test(box.name ?? "");
}

async function select() {
  const boxes = (await Box.list({ apiKey })).filter(ours);
  const known = new Map(boxes.map((b) => [b.id, b]));
  const snapshots = [];
  const all = (await api("/v2/box/snapshots"))?.snapshots ?? [];
  for (const s of all) {
    if (s.status === "deleted" || s.created_at < since || !s.name?.startsWith("eve-")) continue;
    let source = known.get(s.box_id);
    if (!source) {
      source = await api(`/v2/box/${encodeURIComponent(s.box_id)}`);
      if (source) known.set(s.box_id, source);
    }
    if (source && ours(source)) snapshots.push({ ...s, source });
  }
  return { boxes, snapshots };
}

const { boxes, snapshots } = await select();
const since8601 = new Date(since * 1000).toISOString();
console.log(
  `Run ${runId}: boxes labelled ${runLabel}, or unlabelled eve-* test boxes since ${since8601}.`,
);
if (boxes.length === 0 && snapshots.length === 0) {
  console.log("Nothing left from this run.");
  process.exit(0);
}
for (const b of boxes) {
  console.log(`box       ${b.id}  ${b.name}  ${b.status}  labels=[${(b.labels ?? []).join(",")}]`);
}
for (const s of snapshots) {
  console.log(
    `snapshot  ${s.id}  ${s.name}  from ${s.box_id} (${s.source.name}, ${s.source.status})`,
  );
}
if (dryRun) {
  console.log("--dry-run: nothing deleted.");
  process.exit(0);
}

let failed = false;
if (boxes.length > 0) {
  try {
    await Box.delete({ apiKey, boxIds: boxes.map((b) => b.id) });
    console.log(`Deleted ${boxes.length} box(es).`);
  } catch (err) {
    failed = true;
    console.error(`Deleting boxes failed: ${err?.message ?? err}`);
  }
}
if (snapshots.length > 0) {
  try {
    const { deleted } = await Box.deleteSnapshots({
      apiKey,
      snapshotIds: snapshots.map((s) => s.id),
    });
    console.log(`Deleted ${deleted} snapshot(s).`);
  } catch (err) {
    failed = true;
    console.error(`Deleting snapshots failed: ${err?.message ?? err}`);
  }
}

// Check rather than trust the responses: anything still listed is a leak.
const left = await select();
const remaining = [
  ...left.boxes.filter((b) => b.status !== "deleted").map((b) => `box ${b.id} (${b.status})`),
  ...left.snapshots.map((s) => `snapshot ${s.id} (${s.status})`),
];
if (remaining.length > 0) {
  failed = true;
  console.error(`Still on the account after cleanup: ${remaining.join(", ")}`);
} else {
  console.log("Re-listed the account: nothing from this run is left.");
}
process.exit(failed ? 1 : 0);
