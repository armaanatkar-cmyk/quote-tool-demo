import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { updateApp } from "../scripts/update.mjs";

const git = (cwd, ...args) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const commit = (dir, file, text, message) => { writeFileSync(join(dir, file), text); git(dir, "add", "."); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", message); };

// A "remote" with a stable branch, plus a client clone checked out on it.
function setup() {
  const base = mkdtempSync(join(tmpdir(), "nm-update-"));
  const remote = join(base, "remote.git"), seed = join(base, "seed"), client = join(base, "client");
  git(base, "init", "-q", "--bare", "-b", "stable", remote);
  git(base, "clone", "-q", remote, seed);
  git(seed, "checkout", "-q", "-b", "stable");
  commit(seed, "package.json", '{"v":1}', "v1");
  git(seed, "push", "-q", "origin", "stable");
  git(base, "clone", "-q", "-b", "stable", remote, client);
  return { base, seed, client, push: () => git(seed, "push", "-q", "origin", "stable") };
}
const calls = () => { const seen = []; return { seen, install: () => (seen.push("install"), { ok: true, err: "" }), restart: () => (seen.push("restart"), { ok: true, err: "" }) }; };

test("a clone that is not on the update branch is never touched", async (t) => {
  const { base, client } = setup(); t.after(() => rmSync(base, { recursive: true, force: true }));
  git(client, "checkout", "-q", "-b", "main");
  const result = await updateApp({ root: client, ...calls(), healthy: async () => true });
  assert.equal(result.status, "skipped");
  assert.match(result.reason, /development clone/);
});

test("nothing new: no restart", async (t) => {
  const { base, client } = setup(); t.after(() => rmSync(base, { recursive: true, force: true }));
  const c = calls();
  assert.equal((await updateApp({ root: client, ...c, healthy: async () => true })).status, "current");
  assert.deepEqual(c.seen, []);
});

test("a new version is applied and the server restarted; dependencies are installed only when they changed", async (t) => {
  const { base, seed, client, push } = setup(); t.after(() => rmSync(base, { recursive: true, force: true }));
  commit(seed, "app.txt", "a", "code only"); push();
  const c1 = calls();
  const r1 = await updateApp({ root: client, ...c1, healthy: async () => true });
  assert.equal(r1.status, "updated");
  assert.deepEqual(c1.seen, ["restart"]);
  assert.equal(readFileSync(join(client, "app.txt"), "utf8"), "a");
  commit(seed, "package.json", '{"v":2}', "new dependency"); push();
  const c2 = calls();
  assert.equal((await updateApp({ root: client, ...c2, healthy: async () => true })).status, "updated");
  assert.deepEqual(c2.seen, ["install", "restart"]);
});

test("a version that does not start is rolled back, remembered as bad, and not retried", async (t) => {
  const { base, seed, client, push } = setup(); t.after(() => rmSync(base, { recursive: true, force: true }));
  const good = git(client, "rev-parse", "HEAD");
  commit(seed, "broken.txt", "x", "broken release"); push();
  let answers = [false, true]; // new version fails its health check, the old one passes
  const c = calls();
  const result = await updateApp({ root: client, ...c, healthy: async () => answers.shift() });
  assert.equal(result.status, "rolled-back");
  assert.equal(git(client, "rev-parse", "HEAD"), good);
  assert.ok(!existsSync(join(client, "broken.txt")));
  assert.deepEqual(c.seen, ["restart", "restart"]);
  const again = calls();
  const second = await updateApp({ root: client, ...again, healthy: async () => true });
  assert.equal(second.status, "skipped");
  assert.deepEqual(again.seen, []);
  // A newer fix is picked up.
  commit(seed, "fixed.txt", "y", "fixed release"); push();
  assert.equal((await updateApp({ root: client, ...calls(), healthy: async () => true })).status, "updated");
});

test("offline or locally edited clones keep running what they have", async (t) => {
  const { base, client } = setup(); t.after(() => rmSync(base, { recursive: true, force: true }));
  writeFileSync(join(client, "package.json"), '{"v":99}');
  assert.match((await updateApp({ root: client, ...calls(), healthy: async () => true })).reason, /local changes/);
  git(client, "checkout", "--", "package.json");
  git(client, "remote", "set-url", "origin", join(base, "does-not-exist.git"));
  const offline = await updateApp({ root: client, ...calls(), healthy: async () => true });
  assert.equal(offline.status, "skipped");
  assert.match(offline.reason, /could not reach/);
});
