# scanpass

Extension Firefox pour remplir les mots de passe sur Linux depuis l'iPhone : on scanne un QR code, on choisit le compte, et le mot de passe arrive chiffré de bout en bout sur le PC.

> **État : étape 5 sur 5 en cours.** La version 0.2.0 est signée par Mozilla. La relecture de sécurité est faite par l'auteur du code, pas par un expert indépendant.

| Étape | Contenu | État |
|---|---|---|
| 1 | Test d'AutoFill sur l'iPhone | validé |
| 2 | Chiffrement et relais, avec tests | fait |
| 3 | Extension Firefox | validée |
| 4 | Relecture de sécurité et signature Mozilla | fait (0.2.0 signée) |
| 5 | Passkeys (avec FoxKey, projet séparé) | code relu, essai à faire |

## Installer

Firefox 140 ou plus récent. Ouvrir le fichier `.xpi` signé par Mozilla avec Firefox, ou passer par `about:addons` → roue dentée → « Installer un module depuis un fichier… ».

Pour essayer une modification du code sans la faire signer :

1. Récupérer le code sur le PC.
2. Ouvrir `about:debugging#/runtime/this-firefox` dans Firefox.
3. Cliquer sur « Charger un module complémentaire temporaire » et choisir `extension/manifest.json`.

Firefox retire cette version temporaire à sa fermeture.

## Faire signer l'extension (non listée)

« Non listée » veut dire signée par Mozilla, mais absente du catalogue public.

1. Augmenter `version` dans `extension/manifest.json` : Mozilla refuse deux envois avec le même numéro.
2. Créer l'archive : `cd extension && zip -r ../scanpass.zip .`
3. Se connecter sur <https://addons.mozilla.org/developers/>, cliquer sur « Submit a New Add-on », puis choisir **On your own**.
4. Envoyer `scanpass.zip`. Le code n'est pas minifié : pas de code source à fournir en plus.
5. À la réception de l'e-mail de Mozilla, télécharger le fichier `.xpi` signé et l'ouvrir avec Firefox.

Il n'y a pas de mise à jour automatique : chaque nouvelle version doit être signée et installée à la main.

## Mettre en ligne la page et le relais

Il faut un compte Cloudflare gratuit et Node.js 22.19 ou plus récent. Depuis le dossier `relay/` :

```bash
npx wrangler@4.177.0 deploy
```

La page et le relais répondent sur `scanpass.romrd.fr`, un domaine géré par le même compte Cloudflare. Rien n'est mis en ligne sans cette commande : relire les changements avant de la lancer. Ensuite, `npx wrangler@4.177.0 logout` retire l'accès Cloudflare gardé sur le PC.

Pour utiliser une autre adresse, la changer dans `relay/wrangler.toml`, `relay/worker.js`, `page/relay.js`, `extension/relay.js` et `extension/manifest.json`. `npm test` vérifie qu'elle est la même partout.

Pourquoi pas ntfy.sh : depuis décembre 2026, il [refuse les envois des pages web d'autres sites](https://docs.ntfy.sh/publish/#publishing-from-a-website).

## Utiliser

1. Clic droit sur un champ mot de passe, puis **Remplir depuis l'iPhone**.
2. Vérifier le site affiché et scanner le QR code avec l'appareil photo.
3. Sur l'iPhone, vérifier le site, choisir le compte avec l'icône clé, puis toucher **Chiffrer et envoyer**.

Le champ se remplit et la fenêtre se ferme. L'identifiant est aussi rempli si son champ est vide et dans le même formulaire.

## Fichiers

- `page/` : page iPhone, servie par Cloudflare
  - `_headers` : en-têtes de sécurité (CSP, etc.)
  - `protocol.js` : chiffrement et déchiffrement, sans réseau
  - `relay.js` : envoi et réception par le relais
  - `app.js` : comportement de la page
- `extension/` : extension Firefox (Manifest V3)
  - `background.js` : entrée du menu clic droit
  - `field.js` : vérifie puis remplit le champ, dans la page
  - `window.js` : fenêtre du QR code, seul endroit où vit la clé privée
  - `protocol.js`, `relay.js` : copies exactes de `page/`
  - `vendor/` : bibliothèque QR code, avec version et empreinte
- `relay/` : relais Cloudflare, qui transmet le message chiffré, et configuration de la mise en ligne
- `tests/` : tests automatisés

Aucune dépendance à installer et aucune étape de build. Pour lancer les tests (Node.js 22 ou plus récent) :

```bash
npm test
```

## Comment le mot de passe est protégé

1. Le PC crée une paire de clés jetable. La clé publique, un identifiant de session aléatoire et le site sont dans le QR code. La clé privée reste en mémoire et n'est pas exportable.
2. L'iPhone crée aussi une paire jetable. Les deux appareils calculent le même secret sans jamais le transmettre (ECDH P-256, puis HKDF-SHA-256).
3. L'iPhone chiffre avec AES-256-GCM. La clé dépend de la session, des deux clés publiques et du site : un message détourné est indéchiffrable.
4. Le message a toujours la même taille, donc la longueur du mot de passe ne se devine pas.
5. La session expire après 120 secondes et n'accepte qu'un seul message, même invalide.

## Permissions de l'extension

| Permission | Pourquoi |
|---|---|
| `menus` | Ajouter l'entrée au menu du clic droit et retrouver le champ cliqué. |
| `activeTab` | Accéder à l'onglet, seulement après ton clic. Remplace un accès permanent à tous les sites. |
| `scripting` | Exécuter `field.js` dans cet onglet pour remplir le champ. |

L'extension ne peut se connecter qu'au relais.

## Quand le remplissage est refusé

- Site sans HTTPS.
- Champ d'un autre site intégré dans la page.
- Page rechargée, quittée ou fermée pendant l'attente.
- Champ disparu, désactivé ou qui n'est plus un champ mot de passe.
- Message invalide ou délai dépassé.

## Modèle de menace

| Qui | Ce qu'il peut faire |
|---|---|
| Le relais, ou un espion du réseau | Voir au plus l'adresse IP, l'heure, un identifiant de session, l'identifiant de cette installation de l'extension (Firefox l'envoie à chaque connexion) et le message chiffré, ou bloquer le message. Pas lire le mot de passe ni connaître le site. |
| Un inconnu qui connaît l'adresse du relais | Épuiser le quota gratuit et rendre le service indisponible pour la journée. Rien lire. |
| Quelqu'un qui photographie le QR code | Voir le site, faire échouer la session ou envoyer un faux mot de passe. Pas lire le tien. |
| Cloudflare, ou quelqu'un qui pirate le compte Cloudflare ou le domaine | **Tout lire**, à condition de modifier la page iPhone. Le compte Cloudflare doit avoir la double authentification. |
| Quelqu'un qui pirate le compte GitHub du projet | Modifier le code du dépôt. Sans effet tant que ce code n'est ni mis en ligne ni installé : relire avant de le faire. |
| Un site qui affiche son propre QR code scanpass | **Recevoir le mot de passe** si tu le scannes. Le site affiché par la page vient du QR code et ne prouve rien. |

**Règle à suivre : ne scanne que le QR code affiché dans la fenêtre de l'extension.**

## Limites

- L'iPhone voit la page scanpass, pas le vrai site : il ne peut pas vérifier à ta place que le compte choisi correspond.
- Le site rempli voit le mot de passe, comme avec une saisie au clavier.
- Le site visité peut rester dans l'historique de Safari, car il figure dans l'adresse du QR code. Le mot de passe n'y est jamais.
- JavaScript ne garantit pas l'effacement complet d'un mot de passe de la mémoire.
- Le relais dépend de l'offre gratuite de Cloudflare et accepte 20 demandes par minute et par adresse IP.

## Passkeys

scanpass ne gère pas les passkeys : une passkey est liée au vrai site et ne peut pas passer par une page web intermédiaire. Pour cela, il existe [FoxKey](https://github.com/Kawi16/FoxKey), un projet indépendant, limité à Linux, qui demande le Bluetooth.

La version 0.3.1 a été relue le 26 décembre 2026, sans expert indépendant :

- Aucun code malveillant ni envoi de données caché trouvé.
- Le programme Bluetooth publié est identique au bit près à une recompilation du code source (Go 1.22.2-2ubuntu0.5). Archive `foxkey-bridge-0.3.1.tar.gz`, SHA-256 : `23f2c53bec0499d67cf728d3a0dc8ffabcd78613296ddb7add9ed22225488911`.
- L'extension publiée par Mozilla contient le même code que le dépôt.

Risque principal : FoxKey s'exécute sur tous les sites HTTPS. Une mise à jour piégée pourrait donc lire les pages et les mots de passe saisis. **Désactiver ses mises à jour automatiques** dans `about:addons`, et relire chaque nouvelle version avant de l'installer.
