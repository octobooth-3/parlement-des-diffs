import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rmdir, unlink } from "node:fs/promises";
import { createParliamentServer } from "./server.mjs";
import { qrMatrix } from "./qr.mjs";

async function fixture(t, agent) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "parlement-test-"));
  const stateFile = path.join(directory, "state.json");
  let app = await createParliamentServer({ stateFile, agent });
  let info = await app.listen({ host: "127.0.0.1", port: 0 });
  t.after(async () => {
    if (app) await app.close();
    await unlink(stateFile);
    await rmdir(directory);
  });
  return {
    get base() { return `http://127.0.0.1:${info.port}`; },
    async restart() {
      await app.close();
      app = null;
      app = await createParliamentServer({ stateFile, agent });
      info = await app.listen({ host: "127.0.0.1", port: 0 });
    },
  };
}

async function call(base, route, body, headers = {}) {
  const response = await fetch(`${base}${route}`, body === undefined ? { headers } : {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

async function waitFor(base, predicate) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const { data } = await call(base, "/api/state");
    if (predicate(data)) return data;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("La séance n'a pas atteint l'état attendu.");
}

function statusWithHost(base, host) {
  return new Promise((resolve, reject) => {
    http.get(`${base}/api/state`, { headers: { host } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on("error", reject);
  });
}

test("un débat contradictoire ouvre un scrutin persistant, modifiable et clôturable", async (t) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const calls = [];
  const app = await fixture(t, async ({ role, phase, opponent }) => {
    calls.push({ role, phase, opponent });
    if (phase === "opening") await gate;
    return phase === "opening" ? `Intervention ${role}` : `Réponse à ${opponent}`;
  });
  const initial = (await call(app.base, "/api/state")).data;
  assert.equal(initial.filename, "demo.diff");
  assert.match(initial.diff, /req\.body\.cvv/);
  const route = `/api/public/${initial.room}`;
  const voterA = "a".repeat(32);
  const voterB = "b".repeat(32);
  const voterC = "c".repeat(32);

  assert.equal((await call(app.base, `${route}/vote`, { voter: voterA, choice: "for" })).status, 409);
  assert.equal((await call(app.base, "/api/start", {})).status, 202);
  assert.equal((await call(app.base, "/api/start", {})).status, 409);
  release();
  const complete = await waitFor(app.base, (state) => state.debate.phase === "complete");
  assert.equal(complete.voting.open, true);
  assert.equal(calls.length, 4);
  assert.equal(calls.find((entry) => entry.role === "for" && entry.phase === "rebuttal").opponent, "Intervention against");
  assert.equal(calls.find((entry) => entry.role === "against" && entry.phase === "rebuttal").opponent, "Intervention for");

  const votes = await Promise.all([
    call(app.base, `${route}/vote`, { voter: voterA, choice: "for" }),
    call(app.base, `${route}/vote`, { voter: voterB, choice: "against" }),
    call(app.base, `${route}/vote`, { voter: voterC, choice: "against" }),
  ]);
  assert.deepEqual(votes.map((vote) => vote.status), [200, 200, 200]);
  const changed = await call(app.base, `${route}/vote`, { voter: voterA, choice: "against" });
  assert.deepEqual(changed.data.voting.counts, { for: 0, against: 3, total: 3 });
  assert.equal(changed.data.voting.myVote, "against");
  assert.equal((await call(app.base, `${route}/vote`, { voter: "bad", choice: "for" })).status, 400);

  const closed = await call(app.base, "/api/voting", { open: false });
  assert.equal(closed.data.voting.outcome, "against");
  assert.equal((await call(app.base, `${route}/vote`, { voter: voterA, choice: "for" })).status, 409);
  await app.restart();
  const restored = await call(app.base, "/api/state");
  assert.equal(restored.data.room, initial.room);
  assert.equal(restored.data.voting.outcome, "against");
  assert.deepEqual(restored.data.voting.counts, { for: 0, against: 3, total: 3 });
});

test("aucun vote et égalité ne donnent pas de verdict ; la régie est protégée", async (t) => {
  const app = await fixture(t, async ({ role }) => `Argument ${role}`);
  const initial = (await call(app.base, "/api/state")).data;
  assert.equal(await statusWithHost(app.base, "attacker.example"), 403);
  assert.equal((await call(app.base, "/api/start", {}, { Origin: "https://attacker.example" })).status, 403);
  assert.equal((await call(app.base, "/api/start", {})).status, 202);
  await waitFor(app.base, (state) => state.debate.phase === "complete");
  const empty = await call(app.base, "/api/voting", { open: false });
  assert.equal(empty.data.voting.outcome, "none");
  await call(app.base, "/api/voting", { open: true });
  const route = `/api/public/${initial.room}/vote`;
  await call(app.base, route, { voter: "1".repeat(32), choice: "for" });
  await call(app.base, route, { voter: "2".repeat(32), choice: "against" });
  const tie = await call(app.base, "/api/voting", { open: false });
  assert.equal(tie.data.voting.outcome, "tie");
});

test("une erreur d'IA est explicite et une diff invalide n'efface pas la séance", async (t) => {
  const app = await fixture(t, async () => { throw new Error("IA indisponible"); });
  const initial = (await call(app.base, "/api/state")).data;
  assert.equal((await call(app.base, "/api/diff", { filename: "wrong.txt", diff: "pas une diff" })).status, 400);
  assert.equal((await call(app.base, "/api/pr", { url: "https://example.com/o/r/pull/1" })).status, 400);
  assert.equal((await call(app.base, "/api/diff", { filename: "big.diff", diff: `diff --git ${"x".repeat(65536)}` })).status, 413);
  assert.equal((await call(app.base, "/api/start", {})).status, 202);
  const failed = await waitFor(app.base, (state) => state.debate.phase === "error");
  assert.equal(failed.debate.error, "IA indisponible");
  assert.equal(failed.voting.open, false);
  assert.equal(failed.filename, initial.filename);
  const publicView = await call(app.base, `/api/public/${initial.room}`);
  assert.equal(publicView.data.debate.error, "");
  const replacement = await call(app.base, "/api/diff", {
    filename: "test.diff", diff: "diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-old\n+new\n",
  });
  assert.equal(replacement.status, 200);
  assert.equal(replacement.data.debate.phase, "ready");
});

test("le QR code accepte les liens du scrutin et refuse une adresse trop longue", () => {
  const matrix = qrMatrix("http://192.168.10.2:4317/v/123456abcdef");
  assert.equal(matrix.length, 33);
  assert.ok(matrix.every((row) => row.length === 33));
  assert.throws(() => qrMatrix("x".repeat(79)), /trop longue/);
});
