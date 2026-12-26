// Relais scanpass : transmet UN message chiffré de l'iPhone vers le PC.
// Il ne peut pas le lire, ne stocke rien et n'écrit aucun journal.
//
//   GET  /<session> (WebSocket) : le PC attend.
//   POST /<session>             : l'iPhone envoie, le PC reçoit, tout se ferme.

// La page iPhone (dossier page/) est servie à la même adresse que le relais.
const PAGE_ORIGIN = "https://scanpass.romrd.fr";
// Tous les messages scanpass ont exactement cette taille (voir protocol.js).
const MESSAGE_LENGTH = 1491;
const SESSION_MS = 125_000;

function reply(status) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

export default {
  async fetch(request, env) {
    const topic = new URL(request.url).pathname.slice(1);
    if (!/^[A-Za-z0-9_-]{22}$/.test(topic)) return reply(404);

    const origin = request.headers.get("Origin") ?? "";
    if (request.method === "POST") {
      if (origin !== PAGE_ORIGIN) return reply(403);
      if (request.headers.get("Content-Length") !== String(MESSAGE_LENGTH)) return reply(400);
    } else if (request.headers.get("Upgrade") === "websocket") {
      if (!origin.startsWith("moz-extension://")) return reply(403);
    } else {
      return reply(405);
    }

    const ip = request.headers.get("CF-Connecting-IP") ?? "";
    const { success } = await env.LIMITER.limit({ key: ip });
    if (!success) return reply(429);

    // Un objet par session : c'est lui qui relie le PC et l'iPhone.
    return env.SESSIONS.get(env.SESSIONS.idFromName(topic)).fetch(request);
  },
};

export class Session {
  receiver = null;
  used = false;

  async fetch(request) {
    return request.method === "POST" ? this.send(await request.text()) : this.listen();
  }

  // Un seul PC par session.
  listen() {
    if (this.used) return reply(409);
    this.used = true;
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    this.receiver = server;

    const timer = setTimeout(() => this.end(), SESSION_MS);
    const ended = () => {
      clearTimeout(timer);
      this.end();
    };
    server.addEventListener("close", ended);
    server.addEventListener("error", ended);
    // Le PC n'a rien à dire : tout message met fin à la session.
    server.addEventListener("message", ended);
    return new Response(null, { status: 101, webSocket: client });
  }

  // 404 : le PC n'écoute pas, ou plus.
  send(message) {
    if (!this.receiver) return reply(404);
    this.receiver.send(message);
    this.end();
    return reply(204);
  }

  end() {
    const socket = this.receiver;
    this.receiver = null;
    socket?.close(1000);
  }
}
