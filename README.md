# scanpass

Extension Firefox pour remplir les mots de passe sur Linux depuis l'iPhone : on scanne un QR code, on choisit le compte, et le mot de passe arrive chiffré de bout en bout sur le PC.

> **État : étape 2 sur 5.** La page iPhone, le chiffrement et le relais existent. L'extension n'existe pas encore : le projet n'est pas utilisable.

| Étape | Contenu | État |
|---|---|---|
| 1 | Test d'AutoFill sur l'iPhone | validé |
| 2 | Chiffrement et relais, avec tests | fait, envoi réel par ntfy.sh à valider |
| 3 | Extension Firefox | à faire |
| 4 | Relecture de sécurité et signature Mozilla | à faire |
| 5 | Passkeys (étude séparée) | à faire |

## Fichiers

- `docs/` : page iPhone, publiée par GitHub Pages
  - `protocol.js` : chiffrement et déchiffrement, sans réseau
  - `relay.js` : envoi et réception par ntfy
  - `app.js` : comportement de la page
- `tests/` : tests automatisés

Aucune dépendance et aucune étape de build. Pour lancer les tests (Node.js 22 ou plus récent) :

```bash
npm test
```

## Comment le mot de passe est protégé

1. Le PC crée une paire de clés jetable. La clé publique, un identifiant de session aléatoire et le site sont dans le QR code. La clé privée reste en mémoire et n'est pas exportable.
2. L'iPhone crée aussi une paire jetable. Les deux appareils calculent le même secret sans jamais le transmettre (ECDH P-256, puis HKDF-SHA-256).
3. L'iPhone chiffre avec AES-256-GCM. La clé dépend de la session, des deux clés publiques et du site : un message détourné est indéchiffrable.
4. Le message a toujours la même taille, donc la longueur du mot de passe ne se devine pas.
5. La session expire après 120 secondes et n'accepte qu'un seul message, même invalide.

## Modèle de menace

| Qui | Ce qu'il peut faire |
|---|---|
| Le relais ntfy, Google (ntfy peut lui transmettre le message chiffré pour ses notifications), ou un espion du réseau | Voir au plus l'adresse IP, l'heure, un identifiant aléatoire et le message chiffré, ou bloquer le message. Pas lire le mot de passe ni connaître le site. |
| Quelqu'un qui photographie le QR code | Voir le site, faire échouer la session ou envoyer un faux mot de passe. Pas lire le tien. |
| Quelqu'un qui pirate le compte GitHub du projet | **Tout lire**, en modifiant la page iPhone. D'où la double authentification et la protection de la branche publiée. |
| Un site qui affiche son propre QR code scanpass | **Recevoir le mot de passe** si tu le scannes. Le site affiché par la page vient du QR code et ne prouve rien. |

**Règle à suivre : ne scanne que le QR code affiché dans la fenêtre de l'extension.**

## Limites

- L'iPhone voit la page scanpass, pas le vrai site : il ne peut pas vérifier à ta place que le compte choisi correspond.
- Le site rempli voit le mot de passe, comme avec une saisie au clavier.
- JavaScript ne garantit pas l'effacement complet d'un mot de passe de la mémoire.
- ntfy.sh est un service gratuit sans garantie : il limite le nombre de messages par adresse IP et peut en bloquer certains. L'envoi réel par ntfy.sh n'est pas encore validé.
