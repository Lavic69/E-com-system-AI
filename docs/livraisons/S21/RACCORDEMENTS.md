# Raccordements demandés à l'intégrateur — S21 jalon 1

Aucun fichier partagé n'a été modifié. Chaque point ci-dessous décrit le changement, sa raison et ses appelants.

## 1. Workspace et scripts racine (`package.json`)

- Ajouter `apps/storefront` à `workspaces`. Le paquet n'a aucune dépendance ; il utilise `typescript` et `@types/node` déjà déclarés à la racine.
- Ajouter à `typecheck` : `npm run typecheck --workspace @ecom/storefront`.
- Ajouter `"test:storefront": "npm test --workspace @ecom/storefront"` et `"test:s21": "node infra/tests/s21/verify.mjs"`, puis les inclure dans `test:all`.
- `package-lock.json` : régénéré par l'intégrateur après l'ajout du workspace (aucun paquet tiers ajouté).

## 2. Composition Vendure (`apps/commerce/src/vendure-config.ts`)

```ts
import { PublicationPlugin } from './plugins/publication/publication.plugin';
// après ContentPlugin
PublicationPlugin.init({ previewSecret: <secret serveur ≥ 32 octets>, storefrontUrl: `http://127.0.0.1:${session.storefrontPort}` }),
```

- `PublicationPlugin` importe `ContentPlugin` comme module Nest pour obtenir `ContentService` ; il doit rester listé après lui. Vérifié avec la composition G1 complète dans `infra/tests/s21/vendure-config.ts`.
- Sans `previewSecret`, la préparation d'un aperçu est refusée (`PREVIEW_UNAVAILABLE`) : comportement fermé par défaut.
- Aucune migration : le jalon 1 ne crée aucune table. Ordre des migrations G1 inchangé (cinq migrations, vérifié par le test).
- Aucune règle CORS : le storefront appelle l'API de serveur à serveur.

## 3. Secret et session (`infra/dev/session.mjs`, `apps/commerce/src/runtime.ts`)

- Proposition : ajouter un secret dédié `storefrontPreviewSecret` (32 octets aléatoires) dans `prepareSession`, contrôlé par `readSession` comme les autres secrets, et `storefrontPort` dans `LocalSession` (déjà présent dans `sessionPaths`).
- En attendant, la recette dérive ce secret du secret de cookie par HKDF (`ecom-storefront-preview-v1`). La dérivation est déterministe et isole les usages, mais un secret indépendant permet de le faire tourner sans déconnecter les comptes.
- Ajouter `S20`, `S21`, `S22: 'v2'` à la table `missions` pour obtenir `v2-s21-b` avec `--mission=S21 --session=B`. Le harnais S21 construit cette session lui-même en attendant (`infra/tests/s21/harness.mjs`).

## 4. Lanceur local (`infra/dev/run.mjs`)

Démarrer le storefront avec l'API :

```sh
STOREFRONT_API_URL=http://127.0.0.1:<apiPort> STOREFRONT_PORT=<storefrontPort> \
STOREFRONT_FRAME_ANCESTORS=http://127.0.0.1:<dashboardPort>,http://127.0.0.1:<apiPort> \
node apps/storefront/src/server.ts
```

Le processus envoie `{ ready: true, port, theme }` par IPC lorsqu'il est lancé par `fork`, et s'arrête sur SIGTERM ou à la déconnexion IPC.

## 5. Service et extension S11

- `ContentService.insertVersion` écrit `themeVersion: 'local-preview-1'` en dur. Le thème déclare ce schéma comme compatible. Proposition : une constante partagée « schéma de contenu courant », écrite par S11 et lue par le thème, pour qu'un changement du schéma de blocs soit visible dans les versions. Pas bloquant pour le jalon 1.
- Extension S11 : ajouter dans le dossier de page un lien « Voir dans la boutique » vers `/dashboard/storefront/<id>`. Le lien inverse existe déjà dans l'écran S21.
- `PublicationService` réutilise `ContentService.detail` pour le contrôle de permission et de canal. Toute évolution de cette méthode doit conserver ces deux contrôles.

## 6. Contrats S02

Aucun changement demandé pour ce jalon. L'autorisation d'aperçu n'est pas une `Publication` : elle ne crée ni artefact ni pointeur publié. Le contrat `Publication` (état `preview`, artefact, cache) sera utilisé au jalon 3.

## 7. Choix du moteur du storefront

L'architecture prévoit Next.js. Il n'est pas installé et l'ajout d'une dépendance revient à l'intégrateur. Le storefront actuel est un serveur Node sans dépendance ; le thème et la vue sont des fonctions pures, réutilisables depuis des route handlers Next.js. Décision à prendre avant le jalon 3 (artefact de publication et cache).
