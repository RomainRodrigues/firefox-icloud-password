// Fenêtre scanpass. La clé privée n'existe qu'ici, en mémoire : fermer la
// fenêtre la détruit et annule tout.

import { createSession } from "./protocol.js";
import { receiveOne } from "./relay.js";
import qrcode from "./vendor/qrcode-generator.mjs";

const PAGE_URL = "https://romainrodrigues.github.io/firefox-icloud-password/";

const ERRORS = {
  access: "Accès refusé par Firefox : page protégée, ou champ d'un autre site intégré dans la page.",
  field: "Ce champ ne peut pas être rempli.",
  https: "Ce site n'est pas sécurisé (pas de HTTPS). Remplissage refusé.",
  frame: "Ce champ appartient à un autre site intégré dans la page. Remplissage refusé.",
};

const $ = (id) => document.getElementById(id);

function drawQr(text) {
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const margin = 4;
  const scale = 6;
  const count = qr.getModuleCount();
  const canvas = $("qr");
  canvas.width = canvas.height = (count + 2 * margin) * scale;
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#000";
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) context.fillRect((col + margin) * scale, (row + margin) * scale, scale, scale);
    }
  }
}

function hideQr() {
  const canvas = $("qr");
  canvas.hidden = true;
  canvas.width = canvas.height = 0;
}

// Promesse rejetée dès que la page liée disparaît ou que le délai est dépassé.
function watch(port, session) {
  return new Promise((_, reject) => {
    port.onDisconnect.addListener(() => reject(new Error("La page a changé ou s'est fermée. Rien n'a été rempli.")));
    const tick = () => {
      const seconds = Math.ceil((session.expiresAt - Date.now()) / 1000);
      $("remaining").textContent = seconds > 0 ? `Expire dans ${seconds} s` : "";
      if (seconds <= 0) reject(new Error("Délai dépassé. Refais un clic droit sur le champ."));
    };
    tick();
    const timer = setInterval(tick, 1000);
    session.stopClock = () => clearInterval(timer);
  });
}

async function run(params) {
  const origin = params.get("origin");
  const { host } = new URL(origin);
  $("host").textContent = host;
  $("site").hidden = false;
  $("lookalike").hidden = !host.split(".").some((label) => label.startsWith("xn--"));

  // Lien direct avec la page d'origine, coupé par Firefox si elle change.
  const port = browser.tabs.connect(Number(params.get("tab")), {
    frameId: Number(params.get("frame")),
    name: params.get("token"),
  });
  const controller = new AbortController();
  const session = await createSession(origin);
  const interrupted = watch(port, session);
  const orStop = (promise) => Promise.race([promise, interrupted]);

  try {
    const receiver = receiveOne(session.topic, { signal: controller.signal });
    // Le QR code n'apparaît qu'une fois l'écoute active.
    await orStop(receiver.ready.catch(() => { throw new Error("Connexion au relais impossible."); }));
    drawQr(`${PAGE_URL}#${session.fragment}`);
    $("qr").hidden = false;
    $("status").textContent = "Scanne ce QR code avec l'appareil photo de l'iPhone.";

    const message = await orStop(receiver.message.catch(() => { throw new Error("Connexion au relais perdue."); }));
    hideQr();
    const credentials = await session.open(message).catch(() => {
      throw new Error("Message invalide : il ne vient pas de ta page iPhone. Rien n'a été rempli.");
    });

    const reply = new Promise((resolve) => { port.onMessage.addListener(resolve); });
    port.postMessage(credentials);
    const { ok } = await orStop(reply);
    if (!ok) throw new Error("Le champ a disparu ou a changé. Rien n'a été rempli.");
  } finally {
    hideQr();
    session.stopClock();
    session.close();
    controller.abort();
    port.disconnect();
    $("remaining").textContent = "";
  }
}

const params = new URLSearchParams(location.search);
// Retire le site et le jeton de l'adresse de la fenêtre.
history.replaceState(null, "", location.pathname);

if (params.has("error")) {
  $("status").textContent = ERRORS[params.get("error")] ?? ERRORS.access;
} else if (!params.has("origin")) {
  $("status").textContent = "Session terminée. Refais un clic droit sur le champ.";
} else {
  try {
    await run(params);
    $("status").textContent = "Mot de passe rempli.";
    setTimeout(() => window.close(), 1500);
  } catch (error) {
    $("status").textContent = error.message;
  }
}
