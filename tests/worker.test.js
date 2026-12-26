import assert from "node:assert/strict";
import { test } from "node:test";
import worker, { Session } from "../relay/worker.js";

const TOPIC = "A".repeat(22);
const PAGE = "https://romainrodrigues.github.io";
const EXTENSION = "moz-extension://abc";

// Remplace Cloudflare : renvoie 299 si la demande atteint la session.
function environment({ allowed = true } = {}) {
  return {
    LIMITER: { limit: async () => ({ success: allowed }) },
    SESSIONS: { idFromName: (name) => name, get: () => ({ fetch: async () => new Response(null, { status: 299 }) }) },
  };
}

async function status({ path = TOPIC, method = "GET", headers = {}, env = environment() }) {
  const response = await worker.fetch({ url: `https://relais.test/${path}`, method, headers: new Headers(headers) }, env);
  return response.status;
}

test("le relais n'accepte que la page iPhone et une extension Firefox", async () => {
  const post = { method: "POST", headers: { Origin: PAGE, "Content-Length": "1491" } };
  const listen = { headers: { Origin: EXTENSION, Upgrade: "websocket" } };
  assert.equal(await status(post), 299);
  assert.equal(await status(listen), 299);

  assert.equal(await status({ ...post, headers: { ...post.headers, Origin: "https://autre.fr" } }), 403);
  assert.equal(await status({ ...post, headers: { "Content-Length": "1491" } }), 403);
  assert.equal(await status({ ...listen, headers: { ...listen.headers, Origin: "https://autre.fr" } }), 403);
});

test("le relais refuse les demandes anormales", async () => {
  const headers = { Origin: PAGE, "Content-Length": "1491" };
  assert.equal(await status({ method: "POST", headers: { ...headers, "Content-Length": "5000" } }), 400);
  assert.equal(await status({ method: "POST", headers: { Origin: PAGE } }), 400);
  assert.equal(await status({ method: "POST", headers, path: "court" }), 404);
  assert.equal(await status({ method: "POST", headers, path: `${TOPIC}/x` }), 404);
  assert.equal(await status({ headers }), 405);
  assert.equal(await status({ method: "POST", headers, env: environment({ allowed: false }) }), 429);
});

test("une session ne transmet qu'un message", () => {
  const session = new Session();
  assert.equal(session.send("trop tôt").status, 404);
  const log = [];
  session.receiver = { send: (m) => log.push(m), close: () => log.push("fermé") };
  assert.equal(session.send("un").status, 204);
  assert.equal(session.send("deux").status, 404);
  assert.deepEqual(log, ["un", "fermé"]);
});
