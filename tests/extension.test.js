import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { RELAY } from "../docs/relay.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const manifest = JSON.parse(read("extension/manifest.json"));

test("l'iPhone et l'extension utilisent exactement le même code", () => {
  for (const file of ["protocol.js", "relay.js"]) {
    assert.ok(read(`docs/${file}`).equals(read(`extension/${file}`)), `${file} : copier docs/ vers extension/`);
  }
});

test("l'adresse du relais est la même partout", () => {
  const { host } = new URL(RELAY);
  assert.match(read("docs/index.html").toString(), new RegExp(`connect-src https://${host};`));
  assert.ok(read("relay/wrangler.toml").toString().includes(`pattern = "${host}"`));
  assert.match(manifest.content_security_policy.extension_pages, new RegExp(`connect-src wss://${host};`));
});

test("la bibliothèque QR code n'a pas été modifiée", () => {
  const hash = createHash("sha256").update(read("extension/vendor/qrcode-generator.mjs")).digest("hex");
  assert.equal(hash, "ea91d7118a5395289170da848b7c6758b996163bfbccf312591ab65a4911b7c0");
});

test("les permissions restent minimales", () => {
  assert.deepEqual(manifest.permissions, ["activeTab", "menus", "scripting"]);
  for (const key of ["host_permissions", "optional_permissions", "optional_host_permissions", "content_scripts", "web_accessible_resources", "externally_connectable"]) {
    assert.equal(manifest[key], undefined, key);
  }
});

test("le code n'utilise ni stockage, ni console, ni presse-papiers, ni HTML dynamique", () => {
  const files = ["docs/app.js", "docs/protocol.js", "docs/relay.js", "relay/worker.js", "extension/background.js", "extension/field.js", "extension/window.js"];
  for (const file of files) {
    assert.doesNotMatch(read(file).toString(), /localStorage|sessionStorage|indexedDB|storage\.|document\.cookie|console\.\w|clipboard|execCommand|innerHTML|\beval\b/, file);
  }
});
