# Documentation développeur

Comment lancer, modifier, vérifier et publier Sablio. Pour ce que fait l'application, voir [specification.md](specification.md) ; pour les choix techniques et leurs raisons, [faisabilite.md](faisabilite.md) ; pour le détail des fichiers, le tableau « Fichiers » du [README](../README.md).

## En bref

```sh
npm install      # une fois : installe Electron et copie SQLite dans src/vendor/
npm start        # lance la version Electron (fenêtre de bureau)
npm run verifier # tests + captures d'écran + essais d'interface (avant chaque commit)
```

Il n'y a **aucune étape de construction** : les fichiers de `src/` sont servis tels quels, par Electron comme par un serveur HTTP quelconque. Pas de framework, pas de bundler, pas de transpilation.

## Prérequis

| Outil | Pour quoi | Remarque |
|---|---|---|
| Node.js ≥ 22.13 (testé avec 24) | `npm install`, tests, scripts | `node:sqlite` est utilisé sans option par les tests et par `src/main.js` |
| npm | scripts du `package.json` | |
| Un affichage graphique | `npm start`, `npm run captures` | Sous WSL 2 : WSLg (inclus dans Windows 11). Sans écran : `xvfb-run -a npm run captures` |
| Python 3 | serveur HTTP local, `scripts/images-guide.py`, `scripts/icones.py` | Les deux scripts ont besoin de Pillow |
| `unzip` | version Windows portable | |
| `rclone`, `gh` | publication du site, release Windows | Seulement pour publier |

Electron (version exacte fixée dans `package.json`) embarque son propre Node et Chromium : la version de Node installée ne compte que pour les tests et les scripts.

## Lancer la version Electron

```sh
npm install
npm start          # = electron .   (le point d'entrée est src/main.js)
```

- La fenêtre s'ouvre sur `src/index.html`, chargé en `file://`. Rien à servir.
- `F12` ouvre les outils de développement ; `F11` bascule en plein écran. La barre de menus d'Electron est supprimée.
- Une seule instance à la fois : relancer `npm start` met la fenêtre existante au premier plan au lieu d'en ouvrir une deuxième.
- Les modifications de `src/` ne sont pas rechargées à chaud : fermer la fenêtre et relancer `npm start`.

### Où sont les données

La base SQLite est dans le stockage privé de la page (OPFS), à l'intérieur du dossier de données d'Electron :

- Linux / WSL : `~/.config/sablio/` ;
- Windows : `%APPDATA%\sablio\`.

Le chemin exact s'affiche dans **Menu → À propos de Sablio** (ligne « Dossier des données » de l'environnement technique, aussi dans le rapport). Ces données sont **séparées de celles d'Edge ou de Chrome** : une base créée dans le navigateur n'est pas visible dans Electron, et inversement. Pour passer de l'une à l'autre, utiliser une sauvegarde (Menu → Réglages → Données) puis « Restaurer depuis un autre fichier ».

Pour repartir d'une base neuve sans rien perdre ailleurs : fermer Sablio et supprimer `~/.config/sablio/` (ou utiliser **Menu → Réglages → Repartir de zéro**, ou **Mise au point → Réinitialiser la démonstration**).

### Les trois couches d'Electron

Trois couches, volontairement étanches (`contextIsolation`, `sandbox`, pas de `nodeIntegration`) :

1. **Processus principal**, `src/main.js` : fenêtre, mode compact, notifications du système, presse-papiers, essai SQLite natif, captures automatiques. `src/main-ecole-directe.js` y ajoute la connexion à École Directe.
2. **Pont**, `src/preload.js` : expose à la page un seul objet, `window.sablio`, avec des fonctions qui appellent `ipcRenderer.invoke(...)`. La page n'a jamais accès à Node.
3. **Page**, `src/index.html` + `src/app.js` + `src/app/*.js` : toute l'interface. `src/app/plateforme.js` est la seule couche qui sait si `window.sablio` existe (Electron) ou non (navigateur) ; le reste de l'interface passe par elle.

Pour ajouter une fonction qui demande le système (Electron seulement) :

1. `ipcMain.handle('mon-canal', …)` dans `src/main.js` ;
2. une entrée dans `contextBridge.exposeInMainWorld` de `src/preload.js` ;
3. l'appel côté page **par `plateforme.js`**, avec un repli pour le navigateur (ne pas supposer que `window.sablio` existe : la même page tourne en PWA).

## Lancer la version navigateur (PWA)

```sh
python3 -m http.server 8765 --bind 127.0.0.1 -d src
```

Puis `http://localhost:8765/index.html`. Sous WSL, ouvrir cette adresse dans Edge sous Windows : c'est la version publiée, avec service worker et installation possible. Paramètres d'adresse utiles pour le développement :

- `?heure=2026-11-23T10:32` fige l'horloge ; `&profil=primaire|college|superieur` ;
- `&vue=jour&jour=2026-11-24` ou `&vue=semaine` ouvre une vue précise.

Le service worker (`src/sw.js`) met les fichiers en cache : après une modification, recharger en forçant (`Ctrl+Maj+R`) ou, dans les outils de développement, « Application → Service workers → Unregister ». Voir aussi la règle `FICHIERS` / `CACHE` plus bas.

Les données du navigateur sont liées à l'adresse (`localhost:8765` ≠ `sablio.manastria.fr`).

## Vérifier : tests, captures, essais

```sh
npm test           # logique pure, Node uniquement, sans dépendance
npm run captures   # Electron : 53 captures dans captures/, rapport.txt et essais d'interface
npm run verifier   # les deux ; à lancer avant chaque commit
```

- **`npm test`** (`node:test`, `tests/*.test.mjs`) couvre ce qui n'a pas besoin du DOM : `emploi-du-temps.js` (séries, exceptions, cycle A/B, vacances, « Aller à »…), les migrations de `schema.js` (avec le SQLite de Node), le code de secours, les vacances, l'import de devoirs, le client École Directe (contre `tests/faux-ecole-directe.mjs`) et la cohérence des versions.
- **`npm run captures`** lance Electron avec `--captures captures`. Au lieu d'attendre l'utilisateur, `main.js` déroule un scénario (`faireCaptures`) : il fige l'heure, change de vue, appelle les fonctions de `window.sablioEssais` (définies dans `src/app/essais.js`), prend une capture, et ainsi de suite. À la fin, il lit le rapport produit par la page et **échoue (code 1) si un essai d'interface est en échec**.
- Les captures travaillent sur un dossier de données à part, `captures/donnees`, **supprimé et recréé à chaque lancement** : elles ne touchent jamais à votre base.
- `captures/` n'est pas versionné. Quand on modifie l'interface, **regarder les captures** (pas seulement lire « Tous les essais d'interface passent ») : un essai peut passer alors que l'écran est faux.
- Pour ajouter un écran aux captures : ajouter une étape dans `faireCaptures` (`src/main.js`) et, si besoin, une fonction dans `window.sablioEssais` ; pour ajouter un essai de comportement, `src/app/essais.js`. Les essais qui doivent faire échouer la commande écrivent une ligne reconnue par le filtre `echecs` de `main.js` (« ÉCHEC », « NON »…).

Les notifications du système sont exclues des échecs : WSL n'a pas de service de notifications.

## Où est quoi

Le tableau « Fichiers » du [README](../README.md) liste chaque fichier. Les règles qui comptent quand on modifie le code :

- **`src/emploi-du-temps.js`** : logique pure, sans DOM, testée. Toute règle de calcul (occurrences, vacances, temps relatif…) va là, avec son test, plutôt que dans l'interface.
- **`src/app/*.js`** : interface en modules ES. `commun.js` est le socle et **n'importe aucun autre module de `app/`** (sinon l'ordre d'évaluation des modules casse). Un module ne peut pas réaffecter une variable importée : passer par une fonction du module qui la déclare.
- **Nouveau fichier dans `src/`** : l'ajouter à la liste `FICHIERS` de `src/sw.js`, sinon il manque hors ligne. **Incrémenter `CACHE`** à chaque publication qui change des fichiers, sinon les utilisateurs gardent l'ancienne version.
- **Identifiants de stockage** : toujours préfixés `sablio-` (localStorage, IndexedDB, dossier OPFS `.sablio`, cache du service worker, verrou de fenêtre). Changer le nom de la base ou du dossier OPFS **fait perdre leurs données aux utilisateurs**.
- **`src/vendor/sqlite/`** n'est pas versionné : `npm install` le recrée (`scripts/copier-sqlite.mjs`). SQLite est servi par l'application elle-même, jamais par un CDN (elle doit marcher hors ligne).

## Base de données et migrations

Le schéma est dans `src/schema.js` : une table de migrations numérotées, appliquées selon `PRAGMA user_version`. Une base plus récente que le code est refusée.

**Toute nouvelle colonne ou table = une nouvelle migration + un test** dans `tests/schema.test.mjs`. Ne jamais modifier une migration déjà publiée : des bases réelles ont déjà passé cette étape.

Le même fichier sert à l'application (dans le worker `src/stockage-worker.js`) et aux tests : il doit rester importable sans DOM.

## École Directe (Electron seulement)

Le serveur d'École Directe n'autorise (CORS) que `www.ecoledirecte.com` : la connexion ne peut donc pas se faire depuis une page, et la fonction n'existe que dans Electron.

- `src/ecole-directe.js` : client (connexion, question de sécurité, appareil de confiance, emploi du temps, cahier de textes), d'après `hacf-fr/ecoledirecte_api` (MIT). `fetch` est injecté ; il est exclu de la publication web.
- `src/main-ecole-directe.js` : côté processus principal, IPC et stockage chiffré (`safeStorage`) du mot de passe et de l'appareil de confiance dans `<données>/ecole-directe.json`.
- `src/import-devoirs.js` : logique pure de rapprochement et d'import (testée). Les devoirs du prof (importés) sont en lecture seule, réécrits sans question à chaque import où le prof les a changés. Ils viennent en support des devoirs de l'élève : rangés sous le sien (même matière, même jour), ou seuls avec « + Mon devoir ». Pour un élève non autonome, le réglage « Devoirs d'École Directe : en premier » inverse les rôles : le devoir du prof d'abord, une petite zone « Mon devoir » dessous, tapée directement. Ceux de l'élève ne sont jamais modifiés par l'import.
- **Ne jamais retenter une connexion automatiquement** : le compte se bloque.
- Essai réel, dans un terminal et non dans une boucle : `npm run essai-ecole-directe` (réponses brutes dans `essais-ed/`, non versionné). Les tests et les captures utilisent le faux serveur `tests/faux-ecole-directe.mjs`, jamais le vrai.
- Les bases réelles d'élèves ne vont jamais dans `tests/` (`tests/*.sqlite` est ignoré par Git) : données personnelles.

## Guide public

`src/guide/index.html` est la page de présentation (`/guide/`). Ne jamais y nommer un trouble : l'élève ne doit pas se sentir étiqueté. Après un changement visible : `npm run captures`, puis `python3 scripts/images-guide.py` pour régénérer les images du guide à partir des captures.

## Publier

Seulement à la demande du mainteneur. Chaque script a un mode `--essai` qui ne publie rien.

**Site web** (https://sablio.manastria.fr/, Infomaniak, par rclone) :

```sh
scripts/publier.sh --essai   # ce qui serait envoyé ou supprimé
npm run publier              # tests, assemblage dans dist/web, envoi
npm run verifier-en-ligne    # contrôle dans Chromium : console, base, service worker, secours
```

Le script exclut du site `main.js`, `main-ecole-directe.js`, `preload.js` et `ecole-directe.js` (inutiles ou inutilisables dans un navigateur). Il ne synchronise que `sites/manastria.fr/sablio` : ne jamais élargir, le dossier parent contient la page publique et les cours. `web/.htaccess` est publié avec le site.

**Version Windows portable** (non signée) :

```sh
npm run preparer-windows            # dist/windows/Sablio.exe, pour essayer en local
scripts/publier-windows.sh --essai  # archive, rien de publié
npm run publier-windows             # release GitHub vX.Y.Z
```

Demande une nouvelle version dans `package.json` **et** `src/version.js` (`tests/version.test.mjs` vérifie qu'elles concordent) et un commit déjà poussé.

**Où en est-on** : deux tags mobiles, `web` et `release`, suivent ce qui est publié. `npm run etat` montre leur décalage avec `HEAD`. Après publication : `git push -f origin web release`.

## Conventions

- **Tout en français** : interface, noms dans le code, commentaires, documents, messages de commit.
- Messages de commit préfixés : `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`.
- Un commit par étape cohérente ; `npm run verifier` doit passer avant.
- Dépôt `manastria/sablio` (public, donc aucune donnée réelle d’élève ni identifiant dans un commit) : le mainteneur pousse lui-même.

## Dépannage

| Symptôme | Piste |
|---|---|
| `npm start` : aucune fenêtre, erreur d'affichage | Pas de serveur graphique. Sous WSL : Windows 11 à jour et `wsl --update` (WSLg) ; sinon `xvfb-run -a npm run captures` pour les captures |
| Erreur `Failed to send GetTerminationStatus message to zygote` à l'arrêt | Bénigne : Electron arrêté de force |
| La page reste vide, erreur sur `src/vendor/sqlite/…` | `npm install` n'a pas été lancé (ou `node scripts/copier-sqlite.mjs`) |
| En navigateur, SQLite ne se charge pas | Les fichiers `.mjs` et `.wasm` doivent avoir le bon type MIME ; `python3 -m http.server` convient, un serveur de fichiers trop simple non |
| « Sablio est déjà ouvert dans une autre fenêtre » | Une seule fenêtre à la fois peut ouvrir la base (verrou Web Locks) : fermer l'autre onglet ou l'autre instance, puis « Réessayer » |
| Modification invisible dans le navigateur | Service worker : recharger en forçant, ou le désinscrire ; vérifier `FICHIERS` et `CACHE` dans `src/sw.js` |
| Notification « échec » sous WSL | Normal : WSL n'a pas de service de notifications |
| Captures différentes d'un lancement à l'autre | Elles figent l'heure et recréent `captures/donnees` : vérifier qu'aucune autre instance de Sablio n'est ouverte (instance unique) |
