// Exécutée dans la page, au moment du clic droit. Elle doit être autonome :
// Firefox en copie le code, elle ne peut donc rien utiliser hors d'elle-même.
//
// Elle garde une référence au champ cliqué et attend la fenêtre scanpass. Comme
// elle vit dans la page, elle disparaît si la page change : impossible de
// remplir un autre site par erreur.
export function prepareField(targetElementId, token, lifetime) {
  const field = browser.menus.getTargetElement(targetElementId);

  const usable = (element) =>
    element.isConnected && !element.disabled && !element.readOnly && element.checkVisibility({ visibilityProperty: true });
  const isPassword = () => field?.localName === "input" && field.type === "password" && usable(field);

  if (!isPassword()) return { error: "field" };
  if (!window.origin.startsWith("https://")) return { error: "https" };

  // Refuse un champ intégré dans la page d'un autre site.
  try {
    for (let frame = window; frame !== frame.parent; frame = frame.parent) {
      if (frame.parent.origin !== window.origin) return { error: "frame" };
    }
  } catch {
    return { error: "frame" };
  }

  const setValue = (element, value) => {
    element.focus();
    element.value = value;
    element.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  };

  // Champ identifiant : dans le même formulaire, vide, juste avant le mot de passe.
  const findUsername = () => {
    const inputs = [...(field.form?.elements ?? [])];
    return inputs
      .slice(0, inputs.indexOf(field))
      .filter((el) => el.localName === "input" && ["text", "email", "tel"].includes(el.type) && el.value === "" && usable(el))
      .at(-1);
  };

  let connection;
  const stop = () => {
    clearTimeout(timer);
    browser.runtime.onConnect.removeListener(onConnect);
  };
  const onConnect = (port) => {
    if (port.name !== token) return;
    stop();
    connection = port;
    port.onMessage.addListener(({ username, password }) => {
      const ok = isPassword();
      if (ok) {
        const usernameField = username && findUsername();
        if (usernameField) setValue(usernameField, username);
        // La page a pu réagir à l'identifiant : le champ est revérifié.
        if (isPassword()) setValue(field, password);
        else return port.postMessage({ ok: false });
      }
      port.postMessage({ ok });
    });
  };
  const timer = setTimeout(stop, lifetime);
  browser.runtime.onConnect.addListener(onConnect);

  // Firefox peut garder une page quittée en mémoire pour le bouton « retour » :
  // il faut donc couper le lien soi-même.
  window.addEventListener("pagehide", () => {
    stop();
    connection?.disconnect();
  }, { once: true });

  return { origin: window.origin };
}
