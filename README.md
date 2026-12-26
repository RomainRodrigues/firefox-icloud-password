# scanpass

Extension Firefox qui remplit un mot de passe sur un PC Linux depuis un iPhone : on scanne un QR code, on choisit le compte avec AutoFill, et le mot de passe arrive chiffré de bout en bout.

> **Projet de test et de découverte, terminé et non maintenu.** Il a servi à explorer AutoFill, la cryptographie du navigateur, les extensions Firefox et Cloudflare Workers. Le service en ligne (`scanpass.romrd.fr`) est arrêté depuis fin décembre 2026 : l'extension, même signée, ne fonctionne donc plus telle quelle. Le code reste ici comme référence, pas comme un outil à utiliser au quotidien.

## Le problème de départ

Les mots de passe iCloud ne sont pas accessibles depuis Firefox sous Linux. L'iPhone, lui, sait les remplir dans n'importe quelle page web. L'idée : ouvrir une page sur l'iPhone, y laisser AutoFill remplir le mot de passe, puis l'envoyer au PC sans que personne entre les deux puisse le lire.

## Vue d'ensemble

Trois morceaux :

- **l'extension**, sur le PC : affiche le QR code, déchiffre et remplit le champ ;
- **la page web**, sur l'iPhone : reçoit le mot de passe d'AutoFill et le chiffre ;
- **le relais**, chez Cloudflare : transmet le message chiffré, sans pouvoir le lire.

```text
 PC (extension)                  Relais (Cloudflare)            iPhone (page web)
      |                                  |                             |
 1. clic droit sur le champ              |                             |
 2. crée des clés jetables               |                             |
      |--- 3. WebSocket : attend ------->|                             |
      |                                  |                             |
      |=== 4. QR code : clé publique, session, site (par la caméra) ==>|
      |                                  |                             |
      |                                  |          5. AutoFill, puis chiffrement
      |                                  |<-- 6. POST : message chiffré|
      |<-- 7. message chiffré -----------|                             |
 8. déchiffre et remplit                 |                             |
```

## Le parcours en détail

1. **Clic droit.** `background.js` ajoute « Remplir depuis l'iPhone » au menu des champs mot de passe. Le clic donne accès à cet onglet seulement (`activeTab`).
2. **Vérification du champ.** `prepareField` (`field.js`) est exécutée dans la page. Elle refuse un site sans HTTPS ou un champ intégré par un autre site, puis garde une référence au champ cliqué. Si la page change, cette référence disparaît avec elle : impossible de remplir un autre site par erreur.
3. **Création de la session.** `window.js` ouvre une petite fenêtre, se relie à la page avec un jeton aléatoire, crée une paire de clés et un identifiant de session, puis ouvre un WebSocket vers le relais.
4. **QR code.** Il n'apparaît qu'une fois l'écoute active. Les données sont placées après le `#` de l'adresse, une partie que le navigateur n'envoie jamais au serveur.
5. **Page iPhone.** `app.js` efface aussitôt ces données de l'adresse, vérifie leur format et affiche le site et le formulaire. L'utilisateur choisit le compte avec AutoFill.
6. **Envoi.** La page chiffre les identifiants, vide les champs et envoie le message au relais.
7. **Transmission.** Le relais passe le message au PC et ferme la session.
8. **Remplissage.** La fenêtre déchiffre et transmet les identifiants à la page. `field.js` revérifie le champ et le remplit en déclenchant les événements `input` et `change`, pour que les sites modernes voient la saisie. L'identifiant est aussi rempli si son champ est vide et dans le même formulaire.

## Le chiffrement

Tout est dans `protocol.js`, avec l'API Web Crypto du navigateur et aucune bibliothèque externe.

| Étape | Technique | Rôle |
|---|---|---|
| Secret commun | ECDH P-256, une paire jetable par appareil | Calculer le même secret sans le transmettre |
| Clé de chiffrement | HKDF-SHA-256 | Lier la clé à la session, aux deux clés publiques et au site |
| Chiffrement | AES-256-GCM | Cacher le contenu et détecter toute modification |

**Contenu du QR code** : `https://scanpass.romrd.fr/#v=…&k=…&s=…&o=…`

- `v` : version du protocole
- `k` : clé publique du PC
- `s` : identifiant de session (16 octets aléatoires)
- `o` : site à remplir

**Format du message**, 1118 octets, soit 1491 caractères en base64url :

| Version | Clé publique iPhone | IV | Contenu chiffré | Code d'authentification |
|---|---|---|---|---|
| 1 octet | 65 octets | 12 octets | 1024 octets | 16 octets |

- La taille est fixe : la longueur du mot de passe ne se devine pas.
- La clé privée du PC reste en mémoire dans la fenêtre et n'est pas exportable.
- Une session expire après 120 secondes et n'accepte qu'un seul message, même invalide.

## Le relais

`relay/worker.js` est un Cloudflare Worker, prévu pour répondre à la même adresse que la page iPhone.

- `GET /<session>` en WebSocket : le PC attend.
- `POST /<session>` : l'iPhone envoie, le PC reçoit, tout se ferme.

Chaque session a son **Durable Object**, un objet unique chez Cloudflare qui permet aux deux connexions de se retrouver. Le relais ne stocke rien et n'écrit aucun journal. Il vérifie l'origine et la taille des messages, et limite chaque adresse IP à environ 20 demandes par minute.

La première version utilisait ntfy.sh, abandonné car il [refuse les envois des pages web d'autres sites](https://docs.ntfy.sh/publish/#publishing-from-a-website).

## Contenu du dépôt

```text
extension/            Extension Firefox (Manifest V3)
  manifest.json       Permissions et règles de sécurité
  background.js       Entrée du menu clic droit
  field.js            Vérifie puis remplit le champ, dans la page
  window.html/.css    Fenêtre du QR code
  window.js           Session, QR code et déchiffrement
  protocol.js         Copie exacte de page/protocol.js
  relay.js            Copie exacte de page/relay.js
  icon.svg            Icône
  vendor/             Bibliothèque QR code, avec version et empreinte
page/                 Page iPhone
  index.html          Formulaire reconnu par AutoFill
  style.css           Apparence
  app.js              Comportement de la page
  protocol.js         Chiffrement et déchiffrement, sans réseau
  relay.js            Envoi et réception par le relais
  _headers            En-têtes de sécurité (CSP, HSTS, etc.)
relay/                Relais Cloudflare
  worker.js           Code du relais
  wrangler.toml       Configuration de la mise en ligne
tests/                Tests automatisés
  protocol.test.js    Chiffrement, sessions et QR codes invalides
  relay.test.js       Envoi et réception, avec un faux WebSocket
  worker.test.js      Règles du relais
  extension.test.js   Copies identiques, permissions, adresse du relais
package.json          Commande de test
```

`protocol.js` et `relay.js` sont en double, car l'extension et la page sont publiées séparément et sans étape de build. Un test vérifie que les copies sont identiques.

## Permissions de l'extension

| Permission | Pourquoi |
|---|---|
| `menus` | Ajouter l'entrée au menu et retrouver le champ cliqué |
| `activeTab` | Accéder à l'onglet, seulement après un clic |
| `scripting` | Exécuter `field.js` dans cet onglet |

L'extension ne peut se connecter qu'au relais.

## Sécurité : ce qui est protégé, et ce qui ne l'est pas

| Qui | Ce qu'il peut faire |
|---|---|
| Le relais, ou un espion du réseau | Voir l'adresse IP, l'heure, des identifiants techniques et le message chiffré, ou le bloquer. Pas lire le mot de passe ni connaître le site à remplir. |
| Quelqu'un qui photographie le QR code | Voir le site, faire échouer la session ou envoyer un faux mot de passe. Pas lire le vrai. |
| Un site qui affiche son propre QR code scanpass | **Recevoir le mot de passe** si on le scanne. |
| Qui contrôle Cloudflare ou le domaine | **Tout lire**, en modifiant la page iPhone. |

Limites connues, non corrigées :

- **Pas d'association entre le PC et l'iPhone.** La page accepte n'importe quel QR code valide. Signer les QR codes avec une clé connue de l'iPhone réglerait ce point.
- **Perte de la protection d'AutoFill contre les faux sites.** L'iPhone voit la page scanpass, pas le vrai site.
- **Relais facile à saturer.** Les connexions en attente consomment le quota gratuit. L'API « Hibernation » de Cloudflare réduirait ce coût.
- **Limite par adresse IP contournable en IPv6.**
- **Messages parfois inexacts.** « Rien n'a été rempli » peut s'afficher alors que l'identifiant l'a été, et « Envoyé » ne prouve pas que le PC a reçu le message.
- **Mémoire.** JavaScript ne garantit pas l'effacement complet d'un mot de passe.
- **Tests incomplets.** `background.js`, `field.js` et `window.js` n'ont pas de test de comportement automatisé.

Le code a été relu, mais jamais par un expert indépendant.

## Lancer les tests

Node.js 22 ou plus récent, sans rien installer :

```bash
npm test
```

## Le faire fonctionner soi-même

Il faut un compte Cloudflare, un domaine géré par ce compte et Firefox 140 ou plus récent.

1. Remplacer `scanpass.romrd.fr` par son domaine dans `relay/wrangler.toml`, `relay/worker.js`, `page/relay.js`, `extension/relay.js` et `extension/manifest.json`. L'adapter aussi dans `tests/worker.test.js`.
2. Lancer `npm test`, qui vérifie que l'adresse est la même partout.
3. Mettre en ligne la page et le relais :

   ```bash
   cd relay && npx wrangler@4.177.0 deploy
   ```

4. Dans Firefox, ouvrir `about:debugging#/runtime/this-firefox`, cliquer sur « Charger un module complémentaire temporaire » et choisir `extension/manifest.json`. Firefox le retire à sa fermeture.

Pour une installation durable, l'extension doit être signée par Mozilla, avec un autre identifiant dans `manifest.json`. La version 0.2.0 l'a été, en mode non listé.

## Et les passkeys ?

scanpass ne les gère pas : une passkey est liée au vrai site et ne peut pas passer par une page intermédiaire. [FoxKey](https://github.com/Kawi16/FoxKey), un projet indépendant pour Linux, utilise le Bluetooth pour cela. Son code (version 0.3.1) a été relu pendant ce projet, sans rien trouver de malveillant, mais il n'a pas été essayé.
