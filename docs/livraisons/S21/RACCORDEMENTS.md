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
- Le plugin ajoute une route REST `GET /storefront-preview/authorize` à l'API (contrôleur Nest du plugin, aucune modification du cœur). Elle ne fait que rediriger, vers `storefrontUrl` uniquement. Elle suppose que `authOptions.tokenMethod` contient `cookie` (c'est le cas dans `foundation-config.ts`) : c'est le cookie de session de l'administration qui prouve l'identité du marchand. Si un proxy est placé devant l'API, il doit transmettre cette route.
- Le navigateur doit envoyer ce cookie lors de la navigation storefront → API, y compris dans le cadre de l'administration. En local (`127.0.0.1`, ports différents) l'administration, l'API et le storefront sont du même site : vérifié par la recette Chromium. En déploiement, garder l'administration, l'API et le storefront sur le même site (sous-domaines d'un même domaine), sinon le cookie de l'API est un cookie tiers dans le cadre et l'aperçu ne s'ouvre que dans un nouvel onglet. Variable `STOREFRONT_PUBLIC_API_URL` si l'adresse publique de l'API diffère de celle utilisée de serveur à serveur.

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

---

# Jalon 2 (S21b) — navigation, blog, médias et thème

Aucun fichier partagé n'a été modifié. Les points déjà raccordés par l'intégrateur pour le jalon 1 (workspace storefront, scripts `test:s21` et `test:storefront`) restent valables ; `test:s21` couvre désormais les deux jalons.

## 8. Migration candidate et ordre

- Fichier : `apps/commerce/src/plugins/publication/migrations/1795982392540-SiteEntries.ts`. Générée par `node infra/tests/s21/generate-migration.mjs` sur une base jetable portant les cinq migrations G1, puis complétée des déclencheurs d'immuabilité (`site_reject_version_change()` sur `site_entry_version` et `site_lease_event`).
- Tables : `site_entry`, `site_entry_version`, `site_lease_event`. Clés étrangères vers `channel` et entre elles ; aucune table native ni S11 modifiée.
- À ajouter à `dbConnectionOptions.migrations` dans `apps/commerce/src/vendure-config.ts` : `path.join(__dirname, 'plugins/publication/migrations/*.{js,ts}')`. L'horodatage la place après `CheckoutS201795978715265` (S20) ; aucune dépendance avec S20 ni S22, l'ordre entre elles est libre.
- Vérifié : application sur la composition G1 (six migrations) et aucune requête de schéma restante (`pendingSchemaQueries: []`, cas « Démarrage » de `verify.mjs`). L'application combinée avec les migrations S20 et S22 n'a pas été testée ici.

## 9. Composition Vendure

Inchangée par rapport au point 2 : `PublicationPlugin` déclare lui-même ses entités (`SiteEntry`, `SiteEntryVersion`, `SiteLeaseEvent`) et son service. Il doit rester après `ContentPlugin`, dont il réutilise les permissions `ReadContent` et `EditContent` et l'entité `ContentPage` (lecture seule, pour contrôler les liens).

## 10. Service S11 (propositions, non bloquantes)

- **Mécanique de bail commune.** `SiteService` reproduit les règles de `ContentService` (verrou de ligne, révision, jeton de clôture, journal). Proposition : extraire ces règles dans un module partagé du plugin de contenu, utilisé par les pages et les entrées de site, pour qu'une évolution (durée, reprise, protection) s'applique aux deux.
- **Protection S51.** `ContentProtection.assertEditable` ne couvre que `ContentPage`. Proposition : l'étendre aux entrées de site (même appel sous verrou), pour qu'une expérience puisse protéger une navigation ou un article.
- **Schéma de contenu courant** (rappel du point 5) : les entrées de site écrivent déjà leur schéma (`site-<type>-1`) ; le thème déclare ceux qu'il rend.

## 11. Administration

- Routes `/site/navigation`, `/site/article`, `/site/media`, `/site/theme` et leurs détails, entrées de menu dans la section « Boutique et contenu » déclarée par S11. Ordre des entrées : celui de Vendure (alphabétique) ; un ordre explicite relève de la navigation commune.
- L'écran Pages S11 pourrait signaler les navigations qui pointent vers une page (non fait : extension S11).

## 12. Storefront et S20

- Thème `boutique@1.1.0` : l'identité de version change avec le manifeste ; aucun autre appelant.
- `apps/storefront/src/checkout.ts` prépare les requêtes S20 (`addItemToOrder`, `checkoutQuote`, `reserveCheckout`). Le raccordement réel suppose `CheckoutPlugin` dans la composition (point 1 du compte rendu S20), une session de client sur la Shop API (cookie ou jeton) et une page publiée : à faire avec le jalon 3. L'aperçu privé ne doit jamais appeler ces requêtes.
- Adresses publiques prévues par la navigation : `/<langue>/<adresse de page>`, `/<langue>/blog/<adresse d'article>`, `/<langue>/produits/<adresse de produit>`. Le jalon 3 doit servir ces routes depuis l'artefact publié.

## 13. Langues des canaux

Les traductions attendues sont les `availableLanguageCodes` du canal. Les canaux de recette S10 n'ont qu'une langue ; la recette S21b ajoute `en` au canal Belgique. Si chaque marché doit être bilingue, c'est un réglage de canal à décider (configuration, pas code).
