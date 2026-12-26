// Arrière-plan : ajoute l'entrée au menu du clic droit, et rien d'autre.
// Aucun secret ne passe ici : Firefox peut arrêter ce script à tout moment.

import { prepareField } from "./field.js";
import { SESSION_MS } from "./protocol.js";

browser.runtime.onInstalled.addListener(() => {
  browser.menus.create({
    id: "fill",
    title: "Remplir depuis l'iPhone",
    // Visible uniquement sur les champs mot de passe.
    contexts: ["password"],
  });
});

browser.menus.onClicked.addListener(async (info, tab) => {
  const frameId = info.frameId ?? 0;
  const token = crypto.randomUUID();
  let prepared;
  try {
    // Le clic donne accès à cet onglet seulement (permission activeTab).
    const [injection] = await browser.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [frameId] },
      func: prepareField,
      args: [info.targetElementId, token, SESSION_MS],
    });
    prepared = injection.result ?? { error: "access" };
  } catch {
    prepared = { error: "access" };
  }

  const params = new URLSearchParams({ tab: tab.id, frame: frameId, token, ...prepared });
  await browser.windows.create({
    type: "popup",
    url: `window.html?${params}`,
    width: 420,
    height: 680,
    allowScriptsToClose: true,
    // Reste en navigation privée si l'onglet l'est.
    incognito: tab.incognito,
  });
});
