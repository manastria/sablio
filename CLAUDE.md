# Sablio : notes de développement

Application web installable (PWA) en JavaScript, sans framework ni étape de construction : les fichiers de `src/` sont servis tels quels. SQLite compilé en WebAssembly dans un worker, stockage privé du navigateur (OPFS). Electron sert seulement aux captures et essais automatiques (et à une version Windows non signée, bloquée par le Contrôle intelligent des applications). Issu de MyDevoirs (`~/projets/mydevoirs`), qui continue à part.

Tout est en français : interface, code (noms, commentaires), documents, messages de commit (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`).

## Lancer et vérifier

- `npm install` une fois : copie SQLite dans `src/vendor/sqlite/` (non versionné).
- `python3 -m http.server 8765 --bind 127.0.0.1 -d src`, puis `http://localhost:8765/index.html` dans Edge sous Windows (depuis WSL). `?heure=2026-11-23T10:32&vue=jour&jour=2026-11-24` fige l'horloge.
- **Avant chaque commit : `npm run verifier`** = `npm test` (node:test, logique sans DOM, sans dépendance) + `npm run captures` (Electron sous WSLg : 53 captures dans `captures/` et essais d'interface ; la commande échoue si un essai échoue). Les captures écrivent leurs données dans `captures/donnees`, recréé à chaque fois.
- Une modification de l'interface se vérifie en regardant les captures, pas seulement les essais.

## Repères dans le code

- `src/emploi-du-temps.js` : logique pure (séries, exceptions, occurrences, cycle A/B, vacances, jours fériés, temps relatif, « Aller à »). Testée dans `tests/`.
- `src/app/*.js` : interface en modules ES. `commun.js` est le socle et **ne doit importer aucun autre module de `app/`** (sinon l'ordre d'évaluation casse). Un module ne peut pas réaffecter une variable importée : passer par une fonction du module qui la déclare.
- `src/schema.js` : schéma SQLite et migrations numérotées (`PRAGMA user_version`), partagé avec `tests/schema.test.mjs`. Toute nouvelle colonne = nouvelle migration + test.
- `src/ecole-directe.js` : client École Directe (connexion, question de sécurité, appareil de confiance cn/cv, emploi du temps, cahier de textes), d'après `hacf-fr/ecoledirecte_api` (MIT). Hors navigateur seulement (CORS limité à www.ecoledirecte.com) : exclu de la publication web. `fetch` injecté, testé contre un faux serveur. Ne jamais retenter une connexion automatiquement : le compte se bloque. Essai réel : `npm run essai-ecole-directe` dans un terminal, réponses brutes dans `essais-ed/` (non versionné). Dans Electron : `src/main-ecole-directe.js` (IPC, mot de passe et appareil de confiance chiffrés par `safeStorage` dans `<données>/ecole-directe.json`), fenêtre `src/app/import-ed.js`. Les captures utilisent le faux serveur `tests/faux-ecole-directe.mjs`.
- `src/import-devoirs.js` : import de devoirs d'un autre service (logique pure) : correspondance des matières (horaires communs, puis noms), rattachement au cours de Sablio par (date, matière) sans toucher à l'emploi du temps, décision par devoir (nouveau, modifié, fait…). **Deux sortes de devoirs : ceux de l'élève (les siens, modifiables) et ceux du prof (importés, en lecture seule, réécrits sans question quand le prof les change).** Le devoir du prof vient en support, il ne remplace pas : à l'affichage, il se range sous le devoir de l'élève de la même matière le même jour (`rapprocherDevoirs`, `d.prof` dans `donnees.js`), sinon il apparaît seul avec « + Mon devoir ». Réglage « Devoirs d'École Directe : en premier » (élève non autonome, `etat.reglages.devoirsEnt`, préférence `sablio-devoirs-ent`) : le devoir du prof est le principal, et porte au plus un devoir de l'élève (`apparierDevoirs`, `d.mien`), tapé directement dans une petite zone « Mon devoir » de son détail, enregistrée sans bouton. L'import ne touche jamais aux devoirs de l'élève. Colonnes `origine`, `origine_id`, `origine_empreinte`, `controle` (migrations 9 et 10). Un devoir importé puis supprimé ne revient pas.
- `src/vacances.js` : vacances officielles des zones A, B, C (data.education.gouv.fr), **à mettre à jour chaque année**.
- Identifiants de stockage préfixés `sablio-` (localStorage, IndexedDB, OPFS `.sablio`, cache du service worker, verrou de fenêtre). Changer le nom de la base ou du dossier OPFS fait perdre les données des utilisateurs.
- Chaque nouveau fichier de `src/` doit être ajouté à la liste `FICHIERS` de `src/sw.js`, et `CACHE` incrémenté à chaque publication qui change des fichiers. Sauf ceux propres à Electron, exclus de la publication web dans `scripts/publier.sh` (`main.js`, `preload.js`, `ecole-directe.js`, `icones/sablio.ico`…).

## Guide

- Identité manastria (signature, frise, couleur sable, polices) décrite dans `../sio-accueil/CHARTE.md`. Pas de style ni de script dans la page (politique de sécurité) : `guide.css` et `guide.js`. Les fichiers de `guide/` ne sont pas dans la liste `FICHIERS` du service worker.
- `src/guide/index.html` : page publique de présentation et mode d'emploi (`/guide/`). Ne jamais y nommer un trouble (élève non étiqueté). Après un changement visible, `npm run captures` puis `python3 scripts/images-guide.py` pour rafraîchir les images.

## Publier

- `scripts/publier.sh --essai`, puis `npm run publier`, puis `npm run verifier-en-ligne`. Hébergement Infomaniak via rclone, partage `infomaniak-web`, dossier `sites/manastria.fr/sablio` (chemin relatif). Ne jamais synchroniser plus large : le dossier parent contient la page publique et les cours. `sablio.manastria.fr` est un alias du site `manastria.fr` ; le `.htaccess` racine, qui l'aiguille vers ce dossier, est géré dans `../sio-accueil`.
- Version Windows : `scripts/publier-windows.sh --essai`, puis `npm run publier-windows` (nouvelle version dans `package.json` et `src/version.js`, commit poussé). Seulement à la demande du mainteneur.
- Tags mobiles `web` et `release` déplacés par ces deux scripts ; `npm run etat` montre le décalage avec HEAD. Les pousser : `git push -f origin web release`.
- `web/.htaccess` (HTTPS, types MIME `.mjs` et `.wasm`, pas de cache pour la page et le service worker, `/secours`) est publié avec le site.

## Git et GitHub

- Dépôt `manastria/sablio` (**public** : jamais de données réelles d’élève ni d’identifiants dans un commit). Claude prépare tout en local et commite à chaque étape ; le mainteneur pousse lui-même.
