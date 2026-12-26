import assert from "node:assert/strict";
import nodeCrypto from "node:crypto";
import { test } from "node:test";
import { SESSION_MS, createSession, parseFragment, seal } from "../docs/protocol.js";

const ORIGIN = "https://exemple.fr";
const CREDENTIALS = { username: "moi@exemple.fr", password: "p@ss \u{1F511} é\"\\" };

async function setup(origin = ORIGIN) {
  const session = await createSession(origin);
  return { session, target: await parseFragment(`#${session.fragment}`) };
}

function changeByte(message, index) {
  const bytes = Buffer.from(message, "base64url");
  bytes[index] ^= 1;
  return bytes.toString("base64url");
}

test("aller-retour, accents et émojis compris", async () => {
  const { session, target } = await setup();
  assert.equal(target.host, "exemple.fr");
  assert.deepEqual(await session.open(await seal(target, CREDENTIALS)), CREDENTIALS);
});

test("déchiffrable par une autre implémentation (node:crypto)", async () => {
  const ecdh = nodeCrypto.createECDH("prime256v1");
  const receiver = ecdh.generateKeys();
  const salt = nodeCrypto.randomBytes(16);
  const target = await parseFragment(new URLSearchParams({
    v: 1, k: receiver.toString("base64url"), s: salt.toString("base64url"), o: ORIGIN,
  }).toString());
  const message = Buffer.from(await seal(target, CREDENTIALS), "base64url");

  const sender = message.subarray(1, 66);
  const info = Buffer.concat([Buffer.from("scanpass v1\0"), receiver, sender, Buffer.from(ORIGIN)]);
  const key = Buffer.from(nodeCrypto.hkdfSync("sha256", ecdh.computeSecret(sender), salt, info, 32));
  const decipher = nodeCrypto.createDecipheriv("aes-256-gcm", key, message.subarray(66, 78));
  decipher.setAuthTag(message.subarray(-16));
  const plain = Buffer.concat([decipher.update(message.subarray(78, -16)), decipher.final()]);
  assert.deepEqual(JSON.parse(plain.subarray(2, 2 + plain.readUInt16BE(0))), CREDENTIALS);
});

test("la taille du message ne révèle pas la longueur du mot de passe", async () => {
  const { target } = await setup();
  const short = await seal(target, { username: "", password: "a" });
  const long = await seal(target, { username: "x".repeat(200), password: "b".repeat(500) });
  assert.equal(short.length, long.length);
  assert.equal(short.length, 1491, "taille attendue par relay/worker.js");
});

test("deux envois identiques donnent des messages différents", async () => {
  const { target } = await setup();
  assert.notEqual(await seal(target, CREDENTIALS), await seal(target, CREDENTIALS));
});

test("toute modification est refusée", async () => {
  // version, clé publique, IV, contenu, code d'authentification
  for (const index of [0, 1, 30, 66, 78, 500, 1117]) {
    const { session, target } = await setup();
    const message = changeByte(await seal(target, CREDENTIALS), index);
    await assert.rejects(session.open(message), `octet ${index}`);
  }
});

test("un message pour une autre session ou un autre site est refusé", async () => {
  const a = await setup();
  const b = await setup();
  await assert.rejects(a.session.open(await seal(b.target, CREDENTIALS)));

  const c = await setup();
  await assert.rejects(c.session.open(await seal({ ...c.target, origin: "https://autre.fr" }, CREDENTIALS)));

  const d = await setup();
  await assert.rejects(d.session.open(await seal({ ...d.target, sessionId: new Uint8Array(16) }, CREDENTIALS)));
});

test("une session ne sert qu'une fois, même après un échec", async () => {
  const a = await setup();
  const message = await seal(a.target, CREDENTIALS);
  const results = await Promise.allSettled([a.session.open(message), a.session.open(message)]);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected"]);

  const b = await setup();
  await assert.rejects(b.session.open("n'importe quoi"));
  await assert.rejects(b.session.open(await seal(b.target, CREDENTIALS)), /session terminée/);
});

test("une session fermée ou expirée est refusée", async (t) => {
  const a = await setup();
  const first = await seal(a.target, CREDENTIALS);
  a.session.close();
  await assert.rejects(a.session.open(first), /session terminée/);

  // Seule l'horloge avance : le minuteur n'a pas tourné, comme après une veille.
  const b = await setup();
  const second = await seal(b.target, CREDENTIALS);
  t.mock.timers.enable({ apis: ["Date"], now: b.session.expiresAt });
  await assert.rejects(b.session.open(second), /session terminée/);
  assert.equal(SESSION_MS, 120_000);
});

test("la clé privée ne peut pas être exportée", async (t) => {
  const spy = t.mock.method(crypto.subtle, "generateKey");
  const session = await createSession(ORIGIN);
  const { privateKey } = await spy.mock.calls[0].result;
  assert.equal(privateKey.extractable, false);
  await assert.rejects(crypto.subtle.exportKey("jwk", privateKey));
  session.close();
});

test("les identifiants trop longs ou vides sont refusés", async () => {
  const a = await setup();
  await assert.rejects(seal(a.target, { username: "", password: "x".repeat(1100) }), /trop longs/);
  await assert.rejects(a.session.open(await seal(a.target, { username: "x", password: "" })));
});

test("seules les origines HTTPS exactes sont acceptées", async () => {
  for (const origin of ["http://exemple.fr", "https://exemple.fr/", "https://a@exemple.fr", "javascript:alert(1)", "null", ""]) {
    await assert.rejects(createSession(origin), origin);
  }
  const { session } = await setup("https://exemple.fr:8443");
  session.close();
});

test("les QR codes mal formés sont refusés", async () => {
  const { session } = await setup();
  session.close();
  const change = (edit) => {
    const params = new URLSearchParams(session.fragment);
    edit(params);
    return params.toString();
  };
  const bad = [
    "",
    change((p) => p.delete("k")),
    change((p) => p.append("o", "https://autre.fr")),
    change((p) => p.set("x", "1")),
    change((p) => p.set("v", "2")),
    change((p) => p.set("s", "AAAA")),
    change((p) => p.set("s", "../../autre")),
    change((p) => p.set("o", "http://exemple.fr")),
    // Bonne taille, mais pas un point de la courbe.
    change((p) => p.set("k", Buffer.concat([Buffer.of(4), Buffer.alloc(64, 1)]).toString("base64url"))),
  ];
  for (const fragment of bad) await assert.rejects(parseFragment(fragment), fragment);
});
