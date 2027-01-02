# GameFinder

Choisis les jeux, les genres et les univers que tu aimes, puis décris ton envie avec tes mots. GameFinder dresse ton profil, cherche dans la base de [RAWG](https://rawg.io) des jeux qui existent vraiment, vérifie qu'ils tournent sur tes machines, t'explique pourquoi ils devraient te plaire et affiche leur meilleur prix sur PC, d'après [CheapShark](https://www.cheapshark.com).

> « Un jeu d'exploration calme, avec une belle histoire, en une dizaine d'heures »

Application web à héberger chez soi, multi-utilisateurs, avec ta propre clé d'IA : Anthropic, OpenAI, Google Gemini, Mistral, OpenRouter, Groq, DeepSeek, Grok (xAI), ou un serveur compatible OpenAI (Ollama, LM Studio). Sans moteur IA, elle fonctionne en mode simple.

![Des jeux proposés par GameFinder, avec leur explication](docs/accueil.webp)

## Ce que ça fait

- **Premiers pas en deux écrans** : machines, genres et univers (un toucher pour aimer, deux pour éviter), puis quelques jeux auxquels tu as joué, notés de 1 à 10.
- **Une note sur 10 pour chaque jeu**, au curseur : 9 et 10 sont des coups de cœur, 4 et moins des jeux à éviter. Plus la note est haute ou basse, plus elle pèse sur tes suggestions.
- **Recherche en langage naturel**, affichée en direct, que tu affines ensuite (« plus court », « en coopération ») ou en retirant un critère.
- **Aucun jeu inventé** : chaque titre proposé par l'IA est retrouvé sur RAWG et ses contraintes sont revérifiées.
- **Accueil personnel, sans coût d'IA** : « Pour toi », « Parce que tu as aimé… », bonnes affaires, prochaines sorties, pépites.
- **Fiches** : captures, vidéo quand RAWG en a une, durée, notes, studio, série, jeux proches, prix par boutique et prix le plus bas connu.
- **Bonnes affaires** : les promotions PC bien notées, celles qui collent à tes goûts d'abord.
- **On joue ?** : « Choisis pour moi » donne un seul jeu selon le temps et le mode voulus ; « Composer un programme » crée une liste ordonnée sur un thème.
- **Bibliothèque** : à jouer, parties en cours avec les heures, coups de cœur, listes personnelles, partage par lien public révocable.
- **À plusieurs** : recherche et match pour trouver un jeu qui plaît à tout le monde, conseils entre personnes.
- **Alertes** dans l'application : sortie ou baisse de prix d'un jeu de ta liste.
- **Contrôle parental** par compte, sujets à éviter, import CSV, export et suppression de ses données.
- **Administration** : clé RAWG, moteurs IA, quotas, budget, inscriptions (fermées, ouvertes, ou ouvertes avec clé IA personnelle), comptes et accès de chacun aux clés IA de l'instance, sauvegarde, et un panneau de configuration complet.
- **Référencement** : titre, description et aperçus de liens rendus par le serveur, `robots.txt` et `sitemap.xml` générés ; une instance privée peut demander à ne pas être indexée (réglage « Référencement (SEO) »).

## Installation

### YunoHost

Le paquet est dans [gamefinder_ynh](https://github.com/znvcx/gamefinder_ynh) :

```bash
sudo yunohost app install https://github.com/znvcx/gamefinder_ynh
```

### À la main

Node.js 22.13 ou plus récent.

```bash
git clone https://github.com/znvcx/gamefinder.git
cd gamefinder
npm ci
cp .env.example .env   # facultatif
npm start
```

Ouvre http://127.0.0.1:3200. Le premier compte créé devient administrateur (ou celui qui saisit `SETUP_CODE` s'il est défini). Dans Administration, onglet « Base & IA » :

1. colle ta clé RAWG ([à demander ici](https://rawg.io/apidocs)), indispensable ;
2. ajoute un moteur IA, conseillé.

CheapShark ne demande pas de clé.

### Docker

Un `Dockerfile` et un exemple `compose.example.yaml` sont fournis. La base et le secret de chiffrement vivent dans le volume `/data` : sauvegarde-le.

```bash
cp compose.example.yaml compose.yaml   # change au moins SETUP_CODE
docker compose up -d
```

Ouvre http://localhost:3200 et crée le premier compte avec le code d'installation. Derrière un proxy HTTPS, mets `SECURE_COOKIES=true`.

### Démonstration publique

Dans Administration, onglet « Configuration », section « Démonstration », active le **mode démonstration** (ou démarre avec `DEMO_MODE=true`). L'écran de connexion propose alors **Essayer sans compte** : un compte invité jetable, sans adresse e-mail, qui arrive directement sur l'accueil.

- **Budget protégé** : IA coupée pour les invités par défaut (recherche simple, sans coût), ou quota propre s'il est activé ; plafond de comptes invités par jour et par adresse IP ; recherches limitées par adresse IP pour ménager le quota RAWG.
- **Interdits** : administration, partage public, imports, clés personnelles, e-mails et fonctions entre membres.
- **Nettoyage** : un invité inactif au-delà de sa durée de vie (24 h par défaut) est supprimé avec ses données.
- **Garder son profil** : depuis le bandeau, l'invité crée son compte et garde ses avis, ses listes et ses recherches.

Avant une mise en ligne publique, relis [les conditions de RAWG](https://rawg.io/apidocs) : la mention de la source est dans le pied de page.

Pour une démo **100 % hors ligne**, sans aucune clé : `npm run mock` en local, ou `docker compose --profile hors-ligne up demo-hors-ligne` (faux RAWG et faux CheapShark, mode démonstration activé, sur http://localhost:3201).

### E-mail (facultatif)

Pour envoyer des e-mails, ouvre Administration, onglet « Configuration », section « E-mail (Mailgun) » : un guide pas à pas explique où créer le domaine d'envoi et la clé API, quoi saisir, et un bouton envoie un message d'essai à ton adresse. Sans cela, l'application n'envoie jamais d'e-mail.

Une fois l'envoi configuré, renseigne aussi **l'adresse publique** de l'application (champ du même panneau) : elle sert aux liens des e-mails. Chaque personne peut alors demander ses notifications par e-mail dans ses réglages (aucun envoi par défaut, confirmation par lien, désinscription en un clic).

### Essayer sans clé

```bash
npm run mock
```

Un faux RAWG et un faux CheapShark, avec une soixantaine de jeux d'exemple et des images générées. Les chiffres y sont approximatifs et les prix inventés.

Derrière un proxy (nginx, Caddy), laisse `HOST=127.0.0.1`, mets `SECURE_COOKIES=true` et désactive la mise en tampon pour `/api/search` (la réponse arrive en flux).

## À savoir

- Les prix viennent de CheapShark (boutiques PC, en dollars, convertis en EUR, CHF ou USD selon la devise choisie) ou d'IsThereAnyDeal (optionnel, avec clé gratuite, pour les prix locaux). Les prix console ne sont pas couverts.
- Les présentations de RAWG sont en anglais.
- L'offre gratuite de RAWG est limitée en nombre de requêtes et en usage, et demande un lien vers RAWG sur les pages : il est dans le pied de page. Relis [leurs conditions](https://rawg.io/apidocs) avant une mise en ligne publique.

## Réglages (.env)

| Variable | Rôle |
| --- | --- |
| `PORT`, `HOST` | Adresse d'écoute (défaut `127.0.0.1:3200`). |
| `BASE_PATH` | Sous-dossier public derrière le proxy (ex. `/gamefinder`). |
| `DATA_DIR` | Dossier de la base SQLite. |
| `APP_SECRET` | Secret de chiffrement des clés (64 caractères hexadécimaux). Sinon généré dans `.secret`. |
| `SECRET_FILE` | Emplacement du fichier de secret généré quand `APP_SECRET` est absent (défaut `.secret` ; `/data/.secret` dans Docker). |
| `SETUP_CODE` | Code à saisir pour devenir administrateur en créant le premier compte. |
| `RAWG_API_KEY` | Clé RAWG fixée par l'environnement (sinon, saisie dans l'administration). |
| `SECURE_COOKIES` | `true` en HTTPS. |
| `ALLOW_REGISTRATION` | Valeur de départ des inscriptions (modifiable ensuite dans l'administration). |
| `DEMO_MODE` | Valeur de départ du mode démonstration (modifiable ensuite dans l'administration). |
| `TRUST_PROXY` | Proxys dont `X-Forwarded-For` est cru (défaut `loopback` ; `uniquelocal` dans Docker). Sert aux limites par adresse IP. |
| `MOCK_HOST`, `MOCK_PORT`, `MOCK_PUBLIC_URL` | Démo hors ligne en conteneur : où écoute le faux RAWG et où le navigateur trouve ses images. |
| `ALLOW_PRIVATE_URLS` | `true` pour autoriser un moteur IA sur le réseau local (Ollama). |
| `PRICES_URL` | Catalogue public des tarifs, relu une fois par jour quand un moteur IA est branché. Aucune clé n'y est envoyée. Vide : jamais appelé. Par défaut, celui d'OpenRouter. |
| `SSO_HEADER` | En-tête qui porte l'identifiant de la personne connectée au portail (YunoHost : `ynh_user`). Vide : pas de connexion par portail. |
| `SSO_EMAIL_HEADER`, `SSO_NAME_HEADER` | En-têtes de l'adresse et du nom (YunoHost : `ynh_user_email`, `ynh_user_fullname`). |
| `SSO_ADMINS` | Identifiants du portail qui deviennent administrateurs à leur première visite (séparés par des virgules). |
| `SSO_PORTAL_URL` | Adresse du portail, montrée à la place de « Se déconnecter ». |

Les en-têtes du portail ne sont lus que sur les requêtes venues de la machine elle-même (le proxy) : l'application doit écouter sur `127.0.0.1` derrière un proxy qui efface ces en-têtes quand ils viennent du navigateur, ce que fait SSOwat.

```bash
npm run make-admin -- personne@exemple.org   # nommer un administrateur depuis le serveur
npm run reset-link -- personne@exemple.org   # lien de mot de passe oublié (48 h), sans e-mail
```

La sauvegarde et la restauration de la base se font aussi depuis l'administration. Une restauration remplace la base au redémarrage (l'ancienne est gardée dans `gamefinder.before-restore.db`) : l'application doit tourner sous un superviseur qui la relance (systemd, `Restart=on-failure`).

## Participation aux statistiques

À sa première visite, l'administrateur voit un écran qui lui demande si son instance peut être comptée. Sans son accord, rien n'est envoyé. S'il accepte, l'instance envoie une fois par semaine à [ping.zrx.one](https://ping.zrx.one/) : un numéro tiré au hasard, le nom et la version de l'application, le nombre de comptes et le nombre de comptes actifs depuis 30 jours. Aucun nom, aucune adresse, aucun contenu.

Le choix se change à tout moment dans **Administration**, « Participation » ; l'instance est alors retirée des chiffres. `TELEMETRY_URL=` (vide) supprime la question et tout envoi.

## Sécurité

- Clés API (IA et RAWG) chiffrées en AES-256-GCM, liées à leur ligne en base ; jamais renvoyées au navigateur. Le secret vit hors de la base.
- Mots de passe hachés avec scrypt (10 caractères au moins, les plus courants refusés), sessions aléatoires stockées hachées, cookies `HttpOnly` et `SameSite=Strict`.
- Chacun voit ses appareils connectés et peut les déconnecter ; changer d'adresse ou de mot de passe déconnecte les autres appareils. Changer d'adresse, supprimer son compte, télécharger ou restaurer une sauvegarde redemandent le mot de passe.
- Portail : identité lue seulement depuis le proxy local, jamais de rattachement d'office par adresse e-mail, session fermée avec celle du portail.
- En-tête obligatoire sur toute requête qui modifie (anti-CSRF), limitation de débit sur la connexion, l'inscription et les recherches.
- Politique de sécurité du contenu stricte (aucun script tiers, polices auto-hébergées).
- Adresse d'un serveur IA personnalisé vérifiée contre le réseau interne, y compris à la connexion (rebinding DNS), sans suivi de redirection.
- Ce que la personne écrit est transmis à l'IA comme donnée délimitée ; la sélection renvoyée est recoupée avec la liste des jeux réels.

Signaler une faille : voir [SECURITY.md](SECURITY.md).

## Développement

```bash
npm run dev     # redémarre à chaque modification
npm test        # parcours complets (faux RAWG, faux moteur IA) et tests unitaires
```

Pas d'étape de compilation. Voir [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) et [CONTRIBUTING.md](CONTRIBUTING.md).

## Crédits

Données et images des jeux : [RAWG](https://rawg.io). Prix : [CheapShark](https://www.cheapshark.com). Polices : Handjet et Hanken Grotesk (SIL Open Font License).

Licence : MIT.
