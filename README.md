# @miyu/manga — Manga Shelf

Suivi de collection manga : scan ISBN, métadonnées automatiques, code-barres à
montrer au libraire, et suivi des prêts. Multi-utilisateurs, mobile-first.

Exposé sur `https://manga.miyukini.org` (tunnel Cloudflare dédié → `127.0.0.1:3014`).

## Stack

TypeScript · React 18 + Vite + Tailwind · Node + Express · PostgreSQL (Docker) ·
sessions scrypt · PM2 · Cloudflare Tunnel. Aucune clé d'API : les métadonnées
passent par un **proxy serveur** (Google Books puis Open Library).

## Développement

```bash
# 1. Base de données dédiée (une fois)
docker run -d --name manga-postgres --restart unless-stopped \
  -e POSTGRES_USER=manga -e POSTGRES_PASSWORD=<motdepasse> -e POSTGRES_DB=manga \
  -p 127.0.0.1:54330:5432 postgres:17-alpine

# 2. Secrets locaux
cp .env.example .env   # puis renseigner MANGA_DATABASE_URL et MANGA_SESSION_SECRET

# 3. Migrations
npm run migrate

# 4. Dev (Vite:5180 relaie /api et /auth vers le serveur:3014)
npm run dev
```

## Vérifications

```bash
npm run typecheck   # client + serveur
npm run test        # tests unitaires (tsx --test)
npm run lint        # eslint
npm run mscm        # reconstruit l'index MSCM et vérifie l'intégrité
npm run check       # typecheck + test + lint + mscm
```

## Build & production

```bash
npm run build       # client -> dist/ ; serveur -> server/dist/server.mjs
npm start           # node --env-file=.env server/dist/server.mjs (port 3014)
```

Un seul process sert le client construit **et** l'API sur le port 3014.

## Déploiement (PM2 + Cloudflare)

Le tunnel demande une action manuelle côté Cloudflare (compte requis) :

```bash
# 1. Créer le tunnel nommé
cloudflared tunnel create manga
#   La route DNS ne se pose PAS avec `cloudflared tunnel route dns` : le
#   certificat local est rattaché à la zone miyukini-home.org et la commande
#   fabrique « manga.miyukini.org.miyukini-home.org ». Créer le CNAME proxifié
#   <UUID>.cfargotunnel.com dans la zone miyukini.org, par l'API ou le tableau
#   de bord Cloudflare.

# 2. Config du tunnel : copier le modèle et renseigner <UUID>
cp deploy/manga-config.yml.example ~/.cloudflared/manga-config.yml
#   -> remplacer <UUID> et le chemin credentials par ceux de l'étape 1

# 3. Lancer app + tunnel sous PM2
pm2 start ecosystem.config.cjs
pm2 save
```

## Sécurité

- Mots de passe **scrypt** asynchrone + sel, comparaison temps constant.
- Sessions cookie `httpOnly` + `sameSite:strict` + `secure`.
- **CSRF** sur toutes les mutations ; **rate-limit** global + plafond de connexions.
- **Isolation par utilisateur** : chaque requête `items`/`loans` est filtrée par
  le `user_id` de session (défense contre l'accès aux données d'autrui — vérifié
  par test bout à bout).
- Appels de métadonnées **serveur uniquement** (timeouts, taille bornée).
- Secrets hors dépôt (`.env` git-ignoré).

## Modèle de données

`users` · `items` (un tome, rattaché à un user, `UNIQUE(user_id, isbn13)`) ·
`loans` (prêts, actifs si `returned_at IS NULL`) · `metadata_cache` ·
`cover_sources` (provenance des couvertures).

## Couvertures

**Aucune image n'est servie depuis un hôte tiers.** L'API ne renvoie jamais
qu'une URL locale, `/covers/<isbn13>.jpg`, et la CSP le fait respecter
(`img-src 'self' data:`) : une URL distante qui s'y glisserait serait bloquée,
donc visible tout de suite.

Le cache se remplit **à la demande**. Quand le navigateur réclame une couverture
absente du disque, le serveur lit sa provenance dans `cover_sources`, télécharge
l'image, l'écrit et la sert. Le premier affichage paie l'aller-retour (~0,3 s),
tous les suivants sont locaux (~3 ms) et le navigateur la garde un an
(`immutable`).

- **Provenance** — `cover_sources(isbn13 → url)`, alimentée dès que le catalogue
  livre une URL : recherche, agenda des sorties, tomes manquants, ajout.
- **Plusieurs sources, dans l'ordre** — la source du catalogue, puis Open
  Library, puis Amazon. Une seule ne suffit pas : la BnF répond 500 sur
  certaines notices et Open Library ne connaît pas tout, ce qui laissait des
  cases vides. La source qui a réellement livré l'image remplace la précédente,
  pour ne pas rejouer l'échec si le fichier est purgé un jour. Un ISBN
  introuvable partout est mis au repos 30 minutes, plutôt que de relancer trois
  requêtes vouées à l'échec à chaque affichage.
- **Hôtes autorisés** — BnF, Google Books, Open Library, Amazon. Le serveur ne
  télécharge rien d'autre : une URL arrivée en base par accident ne peut pas
  l'emmener ailleurs.
- **Écriture atomique** — fichier temporaire puis renommage, sinon un
  téléchargement coupé laisserait un JPEG tronqué que le cache servirait pour
  toujours. Une image trop petite (< 1,5 ko) est refusée : les sources renvoient
  des vignettes « pas d'image » plutôt qu'un 404 honnête.
- **Une seule requête par ISBN à la fois** — ouvrir la collection réclame trente
  couvertures d'un coup ; sans ça, la même image serait téléchargée en double.
- **Normalisation à l'écriture** — l'image est ramenée à 500 x 750 px maximum et
  réencodée en JPEG progressif (qualité 78) avant d'être écrite. La BnF sert des
  scans en pleine résolution — jusqu'à 1,1 Mo — pour une vignette affichée dans
  120 px de large. Sur le cache constitué ici, 97 fichiers sur 358 pesaient 86 %
  des 52 Mo. Après normalisation : **12,8 Mo, soit -75 %**, sans différence
  visible. Une image que la bibliothèque n'arrive pas à lire ressort intacte :
  une couverture lourde vaut mieux que pas de couverture.
- **Purge** — supprimer le fichier suffit, il sera re-téléchargé à la demande
  (`forgetCover`). Le dossier est `data/covers/`, hors dépôt.
- **Cache déjà constitué** — `npm run recomprimer` applique la normalisation aux
  images téléchargées avant. `-- --essai` montre le résultat sans rien écrire.

## Catalogue local

La base **apprend des recherches**. Chaque recherche d'utilisateur — barre de
recherche, suggestions de tomes suivants, agenda des sorties, complétion d'une
série — dépose ses résultats dans la table `catalog`. La recherche suivante
interroge donc les deux : la source distante *et* ce que la machine sait déjà,
puis fusionne.

Ce n'est pas qu'une optimisation. La BnF est devenue purement injoignable
pendant l'écriture de ce README (TLS refusé, y compris sur ses pages) : sans
catalogue local, l'app n'aurait plus rien eu à répondre. Quand la source FR est
muette, la recherche retombe sur Google Books avant de rendre les mains — même
raisonnement que la chaîne de sources des couvertures.

### Amorçage

Attendre qu'un utilisateur cherche une série pour la connaître donne une app
lente le jour de l'ouverture. `npm run amorcer` remplit à l'avance le catalogue,
les fiches et les couvertures des vingt séries de manga les plus vendues en
France (classements 2025 Livres Hebdo/NielsenIQ-GfK, ActuaLitté, Journal du
Japon — la liste est dans `server/amorcer.ts`, elle se modifie à la main).

```bash
npm run amorcer                                  # les 20 séries
npm run amorcer -- --series="One Piece" --fiches=40
npm run amorcer -- --sans-fiches                 # catalogue + images seulement
```

Le script avance **deux requêtes de front, avec une pause entre les séries**.
La première version en lançait quatre : la BnF a coupé dès la première série et
les dix-neuf suivantes ont rendu zéro, sans que rien ne le signale. Il s'arrête
maintenant après trois séries consécutives sans résultat distant, en nommant la
cause — un amorçage qui rend « 0 » vingt fois de suite doit le dire.

Rien n'est perdu entre deux exécutions : le catalogue déjà constitué est
conservé et une relance reprend là où la source avait lâché.

### Fiches complètes

`metadata_cache` ne conserve une fiche FR **que si elle porte un synopsis** : la
BnF n'en fournit pas, Google est la seule source, et figer une fiche sans résumé
empêcherait de le récupérer plus tard. Le rapport d'amorçage affiche donc deux
nombres, `conservées/consultées` — sans quoi il annoncerait des fiches qui ne
sont pas en base.

## Balisage MSCM

Chaque unité de code porte `@id · @do · @role · @layer · @human`. L'index est
reconstruit par `tools/mscm-index.mjs` (unicité, pas d'orphelin) et publié dans
la séquence MIP (`.mip/…/gpi/mscm-index.md`).

## Limites connues (MVP)

- **Dates de sortie** : saisie manuelle (aucune API fiable pour les parutions FR
  à venir — automatisation AniList/Jikan prévue en séquence ultérieure).
- **Scan** : `BarcodeDetector` natif ; repli clavier toujours disponible. Repli
  ZXing (navigateurs sans BarcodeDetector) à venir.
