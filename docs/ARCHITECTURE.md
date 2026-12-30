# Architecture

Née de MovieFinder, dont elle garde les fondations : comptes, moteurs IA, quotas, configuration, coque de l'interface.

```
navigateur (modules JS natifs, sans build)
   │  fetch JSON, et flux NDJSON pour /api/search
   ▼
Express 5 ─ routes/     auth, catalog, search, me, lists, shares, play, admin
   │        reco/       intent → retrieve → rank → pipeline, et taste (profil)
   │        rawg/       client (cache SQLite, débit), api, normalize
   │        llm/        fournisseurs (Anthropic, OpenAI et compatibles, Gemini)
   │        services/   configuration, moteurs IA, avis (marks), parties (progress), prix, alertes, âges, limites, à plusieurs (social), sélection sans IA (suggest), import, e-mail (mail, via Mailgun), statistiques (telemetry)
   │        lib/        sessions, chiffrement, mots de passe, requêtes sortantes, cache
   ▼
SQLite (node:sqlite)
```

`public/js/vocab.js` est le vocabulaire commun au serveur et au navigateur : genres, thèmes, modes et machines de RAWG, avec leurs libellés français. Ajouter un thème se fait là, et nulle part ailleurs.

## La recherche (`src/reco/`)

| Étape | Fichier | Ce qui se passe |
| --- | --- | --- |
| Comprendre | `intent.js` | L'IA renvoie un plan JSON ; `sanitizeIntent` écarte toute valeur hors format. Sans IA : `heuristicIntent`. |
| Rassembler | `retrieve.js` | Titres de l'IA retrouvés un par un, découverte par genres et thèmes, jeux proches (`similarTo`, car l'équivalent RAWG est payant). |
| Vérifier | `pipeline.js`, `rank.js` | Lecture des meilleurs candidats, contraintes dures (`rejectReason`), prix si un budget est donné, score. |
| Choisir | `rank.js` | L'IA reçoit des lignes compactes ; `sanitizePicks` ne garde que des références de la liste. Sans IA : score calculé et argument déduit (`basicPitch`). |

- Les machines de la personne sont un filtre strict, sauf si la demande en nomme une autre.
- Les durées de RAWG sont des moyennes : `rejectReason` accepte 25 % de plus que le maximum demandé.
- Les avis sont des notes entières de 1 à 10 (`public/js/score.js`, commun au serveur et au navigateur) : 9-10 coups de cœur, 6-8 aimés, 5 neutre, 4 et moins pas aimés. Chaque note a son poids dans le profil (`ratingWeight`). Une base de la version 0.1 (avis -1, 1, 2) est convertie au démarrage (`applyMigrations`), et un ancien export est traduit à l'import.
- `src/db/schema.sql` ne crée que les tables et index manquants. Toute évolution d'une table existante s'ajoute en plus à la fin de `MIGRATIONS` (`src/db/index.js`), numérotée et suivie par `PRAGMA user_version` ; une nouvelle table se recopie dans `test/schema-ancien.sql`. `test/migrations.test.js` vérifie qu'une ancienne base mise à niveau a les mêmes colonnes qu'une neuve.
- Le profil (`taste.js`) réunit les avis et les préférences déclarées (univers aimés ou évités). Il sert au score, au texte envoyé à l'IA et à l'accueil.

## Données de compte (`services/accounts.js`)

Le rattachement d'un compte du portail à un compte classique et l'export des données suivent une même déclaration : chaque table (`ACCOUNT_TABLES` ou `SHARED_TABLES`) et chaque colonne de `users` (`USER_COLUMNS`) y a sa règle. Une table ou une colonne ajoutée à `schema.sql` sans y être déclarée fait échouer `test/accounts.test.js`.

## E-mail (`services/mail.js`)

Envoi par l'API HTTP de Mailgun, sans dépendance. Les réglages sont dans le domaine `mail` du schéma de configuration (région, domaine, clé chiffrée, expéditeur, interrupteur) et se lisent à chaque envoi. Ce domaine porte un `guide` (étapes, liens, bouton d'essai) que l'administration affiche en tête de section : un nouveau fournisseur ou un nouveau « Finder » n'a rien à ajouter côté interface. `POST /api/admin/mail/test` écrit toujours à l'adresse du compte administrateur. Utiliser `mailEnabled()` avant de proposer une fonction qui envoie. `MAILGUN_BASE_URL` ne sert qu'aux tests.

### Notifications par e-mail (`services/mail-notify.js`)

Module identique dans chaque « Finder » (aucune dépendance entre projets : la copie vit dans le projet). Chaque personne choisit pour elle-même : aucun, immédiat ou résumé quotidien, **désactivé par défaut**. Le premier choix passe par une double confirmation : un lien signé (HMAC lié à l'adresse) est envoyé à l'adresse du compte, pour ne jamais écrire à quelqu'un sans son accord ; changer d'adresse annule le consentement. Chaque e-mail porte un lien et un en-tête de désinscription signés. Les liens sont des GET sous `/api/mail/*` (publics, hors authentification) et utilisent l'adresse publique `mail.publicUrl`, obligatoire pour que les notifications partent. Un événement appelle `queueMail(userId, {key, title, body, link})` : la clé est unique par personne (pas de doublon), la file est la table `mail_outbox`, vidée par `startMailScheduler()` (tick d'une minute, regroupement, écart de 5 min en immédiat, heure du résumé réglable, 5 essais puis abandon, purge des messages envoyés après 30 jours, des messages non envoyés 14 jours après leur création). Le même planificateur peut recevoir un callback `refresh(user)` qui calcule les événements en arrière-plan pour les seuls abonnés. Tables : `mail_prefs`, `mail_outbox`. Réglages : `mail.publicUrl`, `mail.digestHour`, `mail.refreshHours`.

## Données externes

- RAWG : réponses en cache ; une copie périmée sert si RAWG ne répond pas. Images servies par `media.rawg.io`, dans les tailles permises par `img()` (`public/js/ui.js`).
- CheapShark (`services/prices.js`) : interrogé après l'affichage (`/api/prices`), jamais bloquant. Les liens passent par sa redirection, comme il le demande.
- Alertes (`services/alerts.js`) : calculées à la visite et, pour les personnes abonnées aux e-mails, en arrière-plan (au plus toutes les six heures par personne). Pas de notification push.

## Démonstration (`services/demo.js`)

`behavior.demoMode` ajoute « Essayer sans compte » à l'écran de connexion. `POST /api/auth/guest` crée un compte `guest = 1` (adresse `@demo.invalid`, sans mot de passe) et une session de la durée de vie d'un invité (`demo.guestTtlHours`). Plafonds : `demo.guestsPerIp` (mémoire), `demo.maxGuestsPerDay` (table `demo_days`, qui compte aussi les invités déjà supprimés), `demo.searchesPerHour` par adresse IP. `enginesFor` coupe l'IA des invités (`reason: 'demo'`) sauf si `demo.allowAi`, avec alors `demo.guestQuota`. Le middleware `denyGuests` ferme l'administration, le partage, les imports, les clés, les e-mails et les fonctions entre membres. `startGuestCleanup()` supprime toutes les 15 minutes les invités inactifs ou sans session valide (cascade). `POST /api/auth/guest/convert` transforme l'essai en compte classique en gardant tout. Côté interface : `public/js/demo.js` (bouton, bandeau, fenêtre « Garder mon profil »). Les invités n'apparaissent pas dans la liste des comptes de l'administration.

## Référencement (`services/seo.js`)

L'interface reste une application à ancres, mais l'accueil, `/a-propos` et `/changelog` sont de vraies adresses : le serveur y renvoie `index.html` avec un en-tête complet (titre, description, adresse canonique, Open Graph, Twitter, données structurées `WebApplication` sur l'accueil, balises de validation) et un contenu lisible sans JavaScript dans `<noscript>`. Arrivée sur l'une d'elles, l'interface passe à la route correspondante (`#/a-propos`). `robots.txt` et `sitemap.xml` sont générés ; toute autre adresse répond 404 (l'application se charge quand même) ; l'API et les partages (`/s/<jeton>`) portent `X-Robots-Tag: noindex`. Réglages du domaine `seo` : indexation (désactivable pour une instance privée), description, adresse de référence (sinon `mail.publicUrl`, sinon celle de la requête), image d'aperçu, codes Google et Bing.

## Interface (`public/`)

- `js/app.js` : routage par ancre. La fiche d'un jeu (`#/j/<id>`) est une page comme les autres, avec son titre d'onglet ; « Retour » remonte l'historique, et chaque entrée d'historique garde sa position de défilement (`history.state.scrollY`) pour retrouver la liste là où on l'avait laissée.
- L'accueil se charge en flux (`GET /api/home/stream`, NDJSON) : le serveur envoie chaque rangée dès qu'elle est prête, avec son rang, et `views/home.js` la place au bon endroit. `/api/home` renvoie le même contenu d'un bloc. Les images se chargent à l'approche de l'écran (`loading="lazy"`).
- La fiche d'un jeu (`views/game.js`) se remplit en trois temps : `GET /api/game/<id>?lite=1` (le cœur), puis `/extras` (captures, vidéo, série) et `/similar` (jeux proches), demandés ensemble et rangés à leur place à l'arrivée. Elle s'affiche aussitôt avec le titre et l'image déjà connus par la liste d'où l'on vient (`state.seen`), et `js/prefetch.js` demande le cœur dès que le pointeur s'attarde sur un jeu.
- Images : la vignette déjà en cache sert de fond, la version nette arrive en fondu (`.blurup`, `fadeIn`). Pendant que l'IA choisit, la recherche annonce les images des meilleurs candidats (`preview`) pour qu'elles soient déjà chargées.
- `js/components.js` : vignettes, rangées, boutons d'avis (un seul écouteur), prix, captures, vidéo.
- `js/rate.js` : le curseur de note, dans la fiche ou en petite fenêtre (bas d'écran sur téléphone) ; `bindRate` le relie à autre chose que le compte (premiers pas, calibrage).
- `js/tastes.js` : choix des genres, univers et machines, partagé par les premiers pas, les réglages et « Mes goûts ».
- `js/views/` : une vue par page ; `render(root, ...params)` renvoie une fonction de nettoyage.

## Tests

`scripts/mock-rawg.mjs` sert aux essais (`npm run mock`) et aux tests. `test/helpers.mjs` démarre l'application dans un dossier temporaire, sans jamais appeler les vrais services.
