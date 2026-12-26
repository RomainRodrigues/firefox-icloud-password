// Transport par le relais scanpass (dossier relay/). Il ne reçoit que des
// messages déjà chiffrés.

// Cette adresse figure aussi dans la CSP de docs/index.html et de
// extension/manifest.json ; `npm test` vérifie qu'elles concordent.
export const RELAY = "https://scanpass-relay.a-configurer.workers.dev";

const REASONS = {
  404: "le PC n'attend plus",
  429: "trop d'essais, attends une minute",
};

// Côté iPhone : envoie un message. Réussit seulement si le PC était à l'écoute.
export async function publish(topic, message) {
  let response;
  try {
    response = await fetch(`${RELAY}/${topic}`, {
      method: "POST",
      body: message,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error("relais injoignable");
  }
  if (!response.ok) throw new Error(REASONS[response.status] ?? `erreur ${response.status} du relais`);
}

// Côté PC : attend un seul message, puis ferme la connexion.
// `ready` aboutit quand l'écoute est active. Il faut l'attendre avant d'afficher
// le QR code, car un message envoyé trop tôt serait refusé.
export function receiveOne(topic, { signal }) {
  const ready = Promise.withResolvers();
  const message = Promise.withResolvers();
  // Une erreur est signalée aux deux ; l'appelant peut n'en attendre qu'une.
  ready.promise.catch(() => {});
  message.promise.catch(() => {});

  const socket = new WebSocket(`${RELAY.replace(/^http/, "ws")}/${topic}`);
  const fail = (reason) => {
    const error = new Error(reason);
    ready.reject(error);
    message.reject(error);
    socket.close();
  };

  socket.addEventListener("open", () => ready.resolve());
  socket.addEventListener("message", ({ data }) => {
    message.resolve(data);
    socket.close();
  });
  socket.addEventListener("error", () => fail("connexion au relais impossible"));
  socket.addEventListener("close", () => fail("connexion au relais fermée"));
  if (signal.aborted) fail("session terminée");
  else signal.addEventListener("abort", () => fail("session terminée"), { once: true });

  return { ready: ready.promise, message: message.promise };
}
