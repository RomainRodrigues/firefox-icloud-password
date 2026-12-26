# scanpass

Extension Firefox pour remplir les mots de passe sur Linux depuis l'iPhone : on scanne un QR code, on choisit le compte, et le mot de passe arrive chiffré de bout en bout sur le PC.

> **État : étape 1 sur 4.** Seule la page de test AutoFill existe. Il n'y a encore ni extension, ni chiffrement, ni envoi.

## Étape 1 : tester AutoFill sur l'iPhone

La page `docs/` contient un identifiant et un mot de passe de test. Elle affiche seulement leur longueur, puis les efface. Sa politique de sécurité (CSP) bloque toute connexion réseau.

### Publier la page

Dans le dépôt GitHub : **Settings → Pages → Deploy from a branch**, puis choisir la branche et le dossier `/docs`.

### À vérifier

Utiliser un compte sans importance.

1. Toucher le champ mot de passe : l'icône clé apparaît au-dessus du clavier.
2. Elle permet de choisir un compte enregistré pour **n'importe quel** site.
3. Après « Vérifier puis effacer », l'identifiant et le mot de passe sont marqués ✅.
4. Safari ne propose pas d'enregistrer le mot de passe pour cette page.
5. Tout fonctionne aussi en ouvrant la page avec l'appareil photo, depuis un QR code.
