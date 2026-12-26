"use strict";

// Étape 1 : vérifier qu'AutoFill remplit cette page.
// Aucun appel réseau, aucun stockage, aucune écriture dans la console.
// Seules les longueurs sont affichées, jamais les valeurs.

const form = document.getElementById("form");
const username = document.getElementById("username");
const password = document.getElementById("password");
const result = document.getElementById("result");

function clearFields() {
  username.value = "";
  password.value = "";
}

function describe(label, length) {
  return length > 0
    ? `✅ ${label} : reçu (${length} caractères)`
    : `❌ ${label} : vide`;
}

form.addEventListener("submit", (event) => {
  // La page ne doit jamais envoyer le formulaire elle-même.
  event.preventDefault();

  const usernameLength = username.value.length;
  const passwordLength = password.value.length;
  clearFields();

  document.getElementById("username-result").textContent = describe("Identifiant", usernameLength);
  document.getElementById("password-result").textContent = describe("Mot de passe", passwordLength);
  result.hidden = false;
});

// Vide aussi les champs quand on quitte la page, pour qu'un retour en arrière
// ne les fasse pas réapparaître.
window.addEventListener("pagehide", clearFields);

document.getElementById("check").disabled = false;
