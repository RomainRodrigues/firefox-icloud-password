import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { publish, receiveOne } from "../docs/relay.js";

const RealWebSocket = globalThis.WebSocket;
let socket;

// Faux WebSocket : le test joue le rôle de ntfy.
class FakeWebSocket extends EventTarget {
  closed = false;
  constructor(url) {
    super();
    this.url = url;
    socket = this;
  }
  send(event) {
    this.dispatchEvent(new MessageEvent("message", { data: typeof event === "string" ? event : JSON.stringify(event) }));
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.dispatchEvent(new Event("close"));
  }
}

beforeEach(() => { globalThis.WebSocket = FakeWebSocket; });
afterEach(() => { globalThis.WebSocket = RealWebSocket; });

test("reçoit un seul message puis ferme la connexion", async () => {
  const { ready, message } = receiveOne("sujet", { signal: new AbortController().signal });
  assert.equal(socket.url, "wss://ntfy.sh/sujet/ws");
  socket.send({ event: "open" });
  await ready;
  socket.send({ event: "keepalive" });
  socket.send({ event: "message", message: "un" });
  assert.equal(socket.closed, true);
  socket.send({ event: "message", message: "deux" });
  assert.equal(await message, "un");
});

test("échoue proprement : annulation, coupure, réponse illisible", async () => {
  for (const act of [(s, c) => c.abort(), (s) => s.close(), (s) => s.dispatchEvent(new Event("error")), (s) => s.send("{")]) {
    const controller = new AbortController();
    const { ready, message } = receiveOne("sujet", { signal: controller.signal });
    act(socket, controller);
    await assert.rejects(ready);
    await assert.rejects(message);
    assert.equal(socket.closed, true);
  }
});

test("une session déjà annulée n'écoute pas", async () => {
  const { ready } = receiveOne("sujet", { signal: AbortSignal.abort() });
  await assert.rejects(ready);
  assert.equal(socket.closed, true);
});

test("l'envoi demande à ntfy de ne pas garder le message, sans cookie ni référent", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () => new Response("{}"));
  await publish("sujet", "chiffré");
  const [url, options] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, "https://ntfy.sh/sujet");
  assert.deepEqual(options.headers, { Cache: "no" });
  assert.equal(options.method, "POST");
  assert.equal(options.body, "chiffré");
  assert.equal(options.credentials, "omit");
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.equal(options.redirect, "error");
});

test("un refus du relais est une erreur", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 429 }));
  await assert.rejects(publish("sujet", "chiffré"));
});
