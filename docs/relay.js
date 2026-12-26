// Transport par ntfy. Le relais ne reçoit que des messages déjà chiffrés.

const RELAY = "https://ntfy.sh";

// Côté iPhone : envoie un message.
// cache=no    : ntfy ne le garde pas sur son disque.
// firebase=no : ntfy ne le transmet pas aux serveurs de Google.
export async function publish(topic, message, relay = RELAY) {
  const response = await fetch(`${relay}/${topic}?cache=no&firebase=no`, {
    method: "POST",
    body: message,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("envoi refusé par le relais");
}

// Côté PC : attend un seul message, puis ferme la connexion.
// `ready` aboutit quand l'écoute est active. Il faut l'attendre avant d'afficher
// le QR code, car un message envoyé trop tôt serait perdu.
export function receiveOne(topic, { signal, relay = RELAY }) {
  const ready = Promise.withResolvers();
  const message = Promise.withResolvers();
  // Une erreur est signalée aux deux ; l'appelant peut n'en attendre qu'une.
  ready.promise.catch(() => {});
  message.promise.catch(() => {});

  const socket = new WebSocket(`${relay.replace(/^http/, "ws")}/${topic}/ws`);
  const fail = (reason) => {
    const error = new Error(reason);
    ready.reject(error);
    message.reject(error);
    socket.close();
  };

  socket.addEventListener("message", ({ data }) => {
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      return fail("réponse du relais illisible");
    }
    if (event.event === "open") ready.resolve();
    if (event.event === "message") {
      message.resolve(event.message);
      socket.close();
    }
  });
  socket.addEventListener("error", () => fail("connexion au relais impossible"));
  socket.addEventListener("close", () => fail("connexion au relais fermée"));
  if (signal.aborted) fail("session terminée");
  else signal.addEventListener("abort", () => fail("session terminée"), { once: true });

  return { ready: ready.promise, message: message.promise };
}
