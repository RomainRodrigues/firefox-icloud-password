import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { RELAY, publish, receiveOne } from "../docs/relay.js";

const RealWebSocket = globalThis.WebSocket;
let socket;

// Faux WebSocket : le test joue le rôle du relais.
class FakeWebSocket extends EventTarget {
  closed = false;
  constructor(url) {
    super();
    this.url = url;
    socket = this;
  }
  open() {
    this.dispatchEvent(new Event("open"));
  }
  deliver(data) {
    this.dispatchEvent(new MessageEvent("message", { data }));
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
  assert.equal(socket.url, `${RELAY.replace("https", "wss")}/sujet`);
  socket.open();
  await ready;
  socket.deliver("un");
  assert.equal(socket.closed, true);
  socket.deliver("deux");
  assert.equal(await message, "un");
});

test("échoue proprement : annulation, coupure, erreur", async () => {
  for (const act of [(s, c) => c.abort(), (s) => s.close(), (s) => s.dispatchEvent(new Event("error"))]) {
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

test("l'envoi se fait sans cookie, référent ni en-tête ajouté", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  await publish("sujet", "chiffré");
  const [url, options] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, `${RELAY}/sujet`);
  assert.equal(options.method, "POST");
  assert.equal(options.body, "chiffré");
  assert.equal(options.credentials, "omit");
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.equal(options.redirect, "error");
  assert.equal(options.headers, undefined);
});

test("un échec d'envoi dit pourquoi", async (t) => {
  let answer = () => new Response(null, { status: 404 });
  t.mock.method(globalThis, "fetch", async () => answer());
  await assert.rejects(publish("sujet", "x"), /le PC n'attend plus/);
  answer = () => new Response(null, { status: 500 });
  await assert.rejects(publish("sujet", "x"), /erreur 500/);
  answer = () => { throw new TypeError(); };
  await assert.rejects(publish("sujet", "x"), /relais injoignable/);
});
