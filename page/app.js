// Page iPhone : lit le QR code, laisse AutoFill remplir, chiffre, envoie.
// Rien n'est stocké ni écrit dans la console.

import { SESSION_MS, parseFragment, seal } from "./protocol.js";
import { publish } from "./relay.js";

const $ = (id) => document.getElementById(id);
const form = $("form");
const username = $("username");
const password = $("password");

let target = null;

function clearFields() {
  username.value = "";
  password.value = "";
}

// Termine la session : plus rien ne peut être envoyé sans un nouveau QR code.
function finish(text) {
  target = null;
  clearFields();
  form.hidden = true;
  $("status").textContent = text;
}

async function start() {
  const fragment = location.hash;
  // Retire tout de suite le contenu du QR code de l'adresse.
  history.replaceState(null, "", location.pathname);

  // Refuse de fonctionner à l'intérieur d'un autre site.
  if (window.top !== window.self) return finish("Cette page ne peut pas être intégrée à un autre site.");
  if (!fragment) return finish("Scanne le QR code affiché par l'extension scanpass.");

  try {
    target = await parseFragment(fragment);
  } catch {
    return finish("QR code invalide. Affiches-en un nouveau sur le PC.");
  }

  $("host").textContent = target.host;
  $("lookalike").hidden = !target.host.split(".").some((label) => label.startsWith("xn--"));
  $("status").textContent = "";
  form.hidden = false;
  setTimeout(() => {
    if (target) finish("Délai dépassé. Affiche un nouveau QR code sur le PC.");
  }, SESSION_MS);
}

form.addEventListener("submit", async (event) => {
  // Le formulaire lui-même ne part jamais : seul le message chiffré est envoyé.
  event.preventDefault();
  if (!target) return;
  if (!password.value) {
    $("status").textContent = "Le mot de passe est vide.";
    return;
  }

  const current = target;
  const credentials = { username: username.value, password: password.value };
  finish("Envoi…");
  try {
    await publish(current.topic, await seal(current, credentials));
    $("status").textContent = "Envoyé. Regarde ton PC, tu peux fermer cette page.";
  } catch (error) {
    $("status").textContent = `Échec de l'envoi : ${error.message}. Affiche un nouveau QR code sur le PC.`;
  }
});

// Vide les champs quand on quitte la page.
window.addEventListener("pagehide", () => finish("Scanne un nouveau QR code."));
// Un nouveau QR code ouvert dans le même onglet repart de zéro.
window.addEventListener("hashchange", () => location.reload());

start();
