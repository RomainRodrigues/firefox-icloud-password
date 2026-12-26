// Protocole scanpass, version 1. Ce fichier est commun à l'iPhone et à
// l'extension : il chiffre et déchiffre, mais ne fait aucun appel réseau.
//
// 1. Le PC crée une paire de clés jetable. La clé publique part dans le QR code,
//    la clé privée reste en mémoire et ne peut pas être exportée.
// 2. L'iPhone crée aussi une paire jetable. Les deux appareils calculent alors
//    le même secret (ECDH), sans que ce secret ne circule jamais.
// 3. Ce secret est transformé en clé de chiffrement (HKDF), liée à la session,
//    aux deux clés publiques et au site. Si un seul élément change, le
//    déchiffrement échoue.
// 4. L'iPhone chiffre avec AES-GCM, qui détecte aussi toute modification.
//
// Message : version (1) | clé publique iPhone (65) | IV (12) | contenu chiffré,
// le tout en base64url.

const VERSION = 1;
const CURVE = { name: "ECDH", namedCurve: "P-256" };
const SESSION_ID_BYTES = 16;
const PUBLIC_KEY_BYTES = 65;
const IV_BYTES = 12;
const TAG_BYTES = 16;
// Taille fixe du contenu : la longueur du mot de passe ne se devine pas.
const PLAINTEXT_BYTES = 1024;
const HEADER_BYTES = 1 + PUBLIC_KEY_BYTES + IV_BYTES;
const MESSAGE_BYTES = HEADER_BYTES + PLAINTEXT_BYTES + TAG_BYTES;

export const SESSION_MS = 120_000;

const encoder = new TextEncoder();

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(text, expectedBytes) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]+$/.test(text)) {
    throw new Error("base64url invalide");
  }
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  // Une seule écriture acceptée par valeur, et la taille exacte.
  if (bytes.length !== expectedBytes || toBase64Url(bytes) !== text) {
    throw new Error("base64url invalide");
  }
  return bytes;
}

function checkOrigin(origin) {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.origin !== origin) {
    throw new Error("origine invalide");
  }
  return url;
}

function importPublicKey(bytes) {
  // Web Crypto refuse ici les points qui ne sont pas sur la courbe.
  return crypto.subtle.importKey("raw", bytes, CURVE, false, []);
}

async function deriveKey({ privateKey, peerKey, sessionId, receiverBytes, senderBytes, origin, usage }) {
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: peerKey }, privateKey, 256));
  const material = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  secret.fill(0);
  const info = concat(encoder.encode("scanpass v1\0"), receiverBytes, senderBytes, encoder.encode(origin));
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: sessionId, info },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

function pack(credentials) {
  const json = encoder.encode(JSON.stringify(credentials));
  if (json.length > PLAINTEXT_BYTES - 2) throw new Error("identifiants trop longs");
  const out = new Uint8Array(PLAINTEXT_BYTES);
  new DataView(out.buffer).setUint16(0, json.length);
  out.set(json, 2);
  return out;
}

function unpack(bytes) {
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint16(0);
  if (length > PLAINTEXT_BYTES - 2) throw new Error("contenu invalide");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(2, 2 + length));
  const { username, password } = JSON.parse(text);
  if (typeof username !== "string" || typeof password !== "string" || password === "") {
    throw new Error("contenu invalide");
  }
  return { username, password };
}

// Côté PC : prépare une session à usage unique pour une origine.
export async function createSession(origin) {
  checkOrigin(origin);
  let keys = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"]);
  const receiverBytes = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const sessionId = crypto.getRandomValues(new Uint8Array(SESSION_ID_BYTES));
  const topic = toBase64Url(sessionId);
  const expiresAt = Date.now() + SESSION_MS;

  const close = () => { keys = null; };
  const timer = setTimeout(close, SESSION_MS);

  return {
    topic,
    expiresAt,
    fragment: new URLSearchParams({ v: VERSION, k: toBase64Url(receiverBytes), s: topic, o: origin }).toString(),

    close() {
      clearTimeout(timer);
      close();
    },

    // Un seul essai : la session est fermée même si le message est invalide.
    async open(message) {
      const privateKey = keys?.privateKey;
      this.close();
      // L'heure est revérifiée : un minuteur peut être retardé par une mise en veille.
      if (!privateKey || Date.now() >= expiresAt) throw new Error("session terminée");

      const bytes = fromBase64Url(message, MESSAGE_BYTES);
      if (bytes[0] !== VERSION) throw new Error("version inconnue");
      const senderBytes = bytes.subarray(1, 1 + PUBLIC_KEY_BYTES);
      const iv = bytes.subarray(1 + PUBLIC_KEY_BYTES, HEADER_BYTES);
      const key = await deriveKey({
        privateKey,
        peerKey: await importPublicKey(senderBytes),
        sessionId, receiverBytes, senderBytes, origin,
        usage: "decrypt",
      });
      const plaintext = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, bytes.subarray(HEADER_BYTES)));
      try {
        return unpack(plaintext);
      } finally {
        plaintext.fill(0);
      }
    },
  };
}

// Côté iPhone : lit et vérifie le contenu du QR code.
export async function parseFragment(fragment) {
  const params = new URLSearchParams(fragment.replace(/^#/, ""));
  if ([...params.keys()].sort().join() !== "k,o,s,v" || params.get("v") !== String(VERSION)) {
    throw new Error("QR code invalide");
  }
  const origin = params.get("o");
  const { host } = checkOrigin(origin);
  const receiverBytes = fromBase64Url(params.get("k"), PUBLIC_KEY_BYTES);
  const topic = params.get("s");
  return {
    origin,
    host,
    topic,
    sessionId: fromBase64Url(topic, SESSION_ID_BYTES),
    receiverBytes,
    receiverKey: await importPublicKey(receiverBytes),
  };
}

// Côté iPhone : chiffre les identifiants pour le PC qui a affiché le QR code.
export async function seal(target, { username, password }) {
  const plaintext = pack({ username, password });
  const keys = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"]);
  const senderBytes = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const key = await deriveKey({
    privateKey: keys.privateKey,
    peerKey: target.receiverKey,
    sessionId: target.sessionId,
    receiverBytes: target.receiverBytes,
    senderBytes,
    origin: target.origin,
    usage: "encrypt",
  });
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext));
  plaintext.fill(0);
  return toBase64Url(concat(Uint8Array.of(VERSION), senderBytes, iv, encrypted));
}
