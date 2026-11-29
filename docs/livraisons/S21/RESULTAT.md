# Résultat S21 — jalon 1 : édition structurée et rendu privé

29 novembre 2026. Le marchand choisit une version d'une page S11 et la voit rendue par le storefront local, avec le premier thème, les prix et les stocks lus au catalogue du marché. Rien n'est publié. Les jalons 2 à 6 restent à réaliser.

| Traçabilité | Valeur |
|---|---|
| branche | `timon/task/0d278816-c8e8-4000-a537-0d3e9ecdc3dd` |
| base_sha | `f861ebe9acc091ef33d3ff4f6a3d1c1ca03a2257` (fusion de la PR G1 #1 sur `main`) |
| répertoire | worktree Timon de la tâche |
| commits | un commit local de livraison sur la branche (voir `git log f861ebe..HEAD`) |
| push | non effectué |
| destination_integration | intégrateur de la vague V2, puis `main` |
| tests | voir « Vérifications » |
| raccordements | [RACCORDEMENTS.md](RACCORDEMENTS.md) |
| limites | voir « Limites » ; **Validation UI en attente** dans Responsively |

## Réalisation

**Édition.** L'édition structurée reste celle de S11 : blocs texte, média et référence produit, versions immuables, baux et sélection. Le jalon n'ajoute pas de second éditeur. L'écran S21 relit les pages, versions et baux par les requêtes S11 et renvoie vers le dossier de page pour les modifier.

**API (`apps/commerce/src/plugins/publication/`).**
- `issueStorefrontPreview(pageId, version, expectedRevision)` (Admin API, droit `ReadContent`) contrôle la page dans le canal actif par `ContentService.detail`, refuse une révision dépassée (`TARGET_VERSION_CHANGED`) et signe une autorisation HMAC-SHA256 de dix minutes. Elle porte la page, la version, le canal, le compte et la révision, sans aucun contenu.
- `storefrontPreview(grant)` (Shop API, publique) n'accepte qu'une signature exacte, de forme stricte et non expirée. À chaque rendu, le serveur recharge le compte émetteur avec ses rôles, recrée son contexte dans le canal et refait le contrôle `ReadContent` de S11. Un rôle retiré coupe l'accès au rendu suivant. Si la révision a changé, la réponse ne contient aucun contenu (`state: stale`). Elle donne l'état du bail selon l'horloge PostgreSQL, et l'existence de chaque référence produit ou média dans le canal.
- Aucun prix ni stock ne transite par ce module.

**Storefront (`apps/storefront/`).** Serveur Node 24 sans dépendance. Il échange l'autorisation contre un cookie `HttpOnly` limité à l'aperçu, puis la retire de l'adresse par une redirection. À chaque affichage, il relit l'aperçu, puis les produits par la Shop API du canal de la page (`priceWithTax`, `currencyCode`, `stockLevel`). Les réponses sont privées (`no-store`, `noindex`), sans script, et toute autre adresse répond 404 : aucun brouillon n'est public. Le détail des routes est dans le [README](../../../apps/storefront/README.md).

**Thème.** `boutique@1.0.0`, identité `boutique@1.0.0+sha256:<16 hex>` calculée sur les fichiers de rendu listés dans le manifeste et exposée par `/health`, l'en-tête `X-Theme-Version` et le pied de l'aperçu. Le thème déclare les schémas de contenu qu'il sait rendre (`local-preview-1`) et refuse les autres. Texte échappé, formats monétaires par langue et devise, états de stock, produit retiré, produit non vendable, média absent.

**Administration (`apps/dashboard/src/extensions/publication/`).** Entrée « Rendu boutique » dans la section « Boutique et contenu » : liste des pages du canal, puis écran de rendu avec choix de version, état (brouillon, validée, sélectionnée), état du bail, empreinte du contenu, mention « non publiée », bouton de préparation, cadre du rendu (largeur du panneau ou 390 px) et lien vers un nouvel onglet. Conflit de révision affiché avant tout rendu, avec rechargement explicite. Couleurs, espacements, rayons, contrôles de 44 px et focus suivent la direction S01, limités à `.sfp`.

**États lisibles, sans rendu trompeur.**

| Situation | Résultat |
|---|---|
| Page modifiée après la préparation | Storefront `409` « La page a changé », aucun contenu ; préparation sur ancienne révision refusée (`TARGET_VERSION_CHANGED`) |
| Bail expiré | Rendu exact de la version, avertissement explicite ; l'écriture reste refusée par S11 (`EDIT_LEASE_LOST`) |
| Produit supprimé ou absent du canal | Bloc remplacé par « Ce produit a été retiré du catalogue », aucun prix, avertissement « ne pourra pas être publiée en l'état » |
| Produit désactivé | « Non disponible à la vente sur ce marché », distinct de la suppression |
| Schéma de contenu inconnu du thème | `422` « Thème incompatible », aucun rendu approximatif |
| API injoignable | `503` « Catalogue injoignable », aucun prix |
| Anonyme, lien falsifié, autre secret, expiré, droits retirés | `401`, `403`, `403`, `410`, `403` sans contenu |

## Vérifications

| Commande | Résultat | Preuve |
|---|---|---|
| `npm run typecheck` (commerce + Dashboard, extension incluse) | réussi | `preuves/typecheck.txt` |
| `tsc -p apps/storefront/tsconfig.json` et `node --test` storefront | réussi, **8/8** | `preuves/storefront-tests.txt` |
| `npx tsc -p infra/tests/s21/tsconfig.json` | réussi | — |
| `npm run build` (avec `ECOM_SESSION_FILE` d'une session de recette ; le défaut `.data/v0-s00-a` est absent du worktree) | réussi | `preuves/build.txt` |
| Build Dashboard composé S21 (`infra/tests/s21/vite.config.mts`) | réussi, extension présente dans le bundle | `preuves/dashboard-build-s21.txt` |
| `node infra/tests/s21/verify.mjs`, API Vendure et PostgreSQL réels | **11/11** | `preuves/integration.json`, `preuves/verify.txt` |
| `npm run test:s11` (non-régression) | **19/19** | `preuves/test-s11.txt`, `preuves/s11-integration.json` |
| `infra/tests/s21/browser.mjs`, Chromium isolé, ressources v2-s21-b | **17 parcours, 28 captures**, débordement horizontal mesuré nul, aucune erreur de page | `preuves/ui/browser.json`, `preuves/ui/*.png` |

Les onze scénarios réels couvrent : démarrage sur la composition G1 avec cinq migrations inchangées ; identité de thème stable après redémarrage ; page Belgique avec produit importé par S10 rendue à 12,90 € et « En stock », valeurs identiques à la Shop API, sans prix ni stock dans le document stocké ; page États-Unis à 15,90 $ en anglais ; prix passé à 14,90 € et stock à 0, rendu suivant à jour sans nouvelle version ni changement d'empreinte ; refus anonymes et falsifications (adresse publique, cookie d'un autre aperçu, charge modifiée, autre secret, expiration, Admin API sans session) ; droits relus à chaque rendu (rôle retiré, page d'un autre canal, lecteur sans `ReadContent`) ; conflit de version ; bail expiré ; référence supprimée et produit désactivé ; API injoignable.

La recette graphique a capturé, aux quatre dimensions 1440×900, 1024×768, 390×844 et 360×800 : liste des pages, écran de rendu avec le cadre, storefront Belgique et États-Unis. Elle a aussi capturé le conflit dans l'administration (1440, 390), la référence supprimée (1440, 360), le bail expiré et l'aperçu périmé (1440, 390), l'accès anonyme (390) et le cadre en largeur mobile. Deux défauts vus sur les captures ont été corrigés puis vérifiés : sélecteur de version vide avant ouverture (libellés fournis à Base UI) et message de conflit placé sous la ligne de flottaison (déplacé au-dessus du bouton).

Observation : le stock d'un marché dépend des emplacements de son canal. Dans la recette graphique, la carafe est « En stock » en Belgique (stock à l'entrepôt belge) et « Out of stock » aux États-Unis (aucun stock à l'entrepôt américain). C'est la valeur de la Shop API, pas un défaut du rendu.

## Chemins

- `apps/commerce/src/plugins/publication/` : `preview-grant.ts`, `publication.service.ts`, `publication.plugin.ts`.
- `apps/dashboard/src/extensions/publication/` : `index.tsx`, `style.css`.
- `apps/storefront/` : `package.json`, `tsconfig.json`, `README.md`, `src/` (serveur, client API, vue, aperçu, thème), `test/`.
- `infra/tests/s21/` : configuration composée, serveur, harnais, `verify.mjs`, `browser.mjs`, configuration Vite, README.
- `docs/livraisons/S21/` : ce compte rendu, raccordements, preuves.

Contrats : aucun changement. Migrations : aucune. Nouvelles dépendances : aucune.

## Simulations et accès

- Aucune simulation dans le parcours : produits, prix, stocks, pages, versions, baux, rôles et canaux sont réels. L'expiration du bail est forcée en SQL, comme dans S11/G1.
- Secret d'aperçu dérivé du secret de cookie de session (recette) ; source définitive à choisir par l'intégrateur.
- Playwright vient du cache npx local, hors dépôt (`PLAYWRIGHT_MODULE`).
- `node_modules` racine et Dashboard du worktree sont des liens symboliques vers le dépôt principal, créés pour exécuter les contrôles sans installation. Ils ne sont pas versionnés.

## Limites

- **Validation UI en attente** dans Responsively App : aucun créneau graphique attribué ni accès au contrôle de l'ordinateur pour cette tâche autonome. Écrans à vérifier : `/dashboard/storefront` (liste), `/dashboard/storefront/<id>` (choix de version, préparation, cadre, bouton « Mobile 390 px », conflit et rechargement), storefront `/apercu/<id>` (page Belgique, page États-Unis, référence retirée, bail expiré, aperçu périmé, accès anonyme). Dimensions : 1440×900, 1024×768, 390×844, 360×800. Les captures Chromium ne remplacent pas cette recette.
- Storefront sans Next.js (non installé ; décision de dépendance à l'intégrateur).
- L'autorisation d'aperçu est sans état : elle reste valable jusqu'à son expiration (10 minutes au plus) pour son compte, tant que ce compte garde `ReadContent` ; une déconnexion ne la révoque pas. Le premier passage par `/apercu?grant=` place l'autorisation dans l'adresse avant la redirection ; le storefront ne journalise pas les adresses.
- Non testés de bout en bout : bloc média (couvert par le code et la recette S11 pour l'aperçu admin), refus `PREVIEW_UNAVAILABLE` sans secret (relu, non exécuté), schéma de thème incompatible (test unitaire seulement, une version stockée ne peut pas être modifiée). Safari, appareils physiques et audit d'accessibilité complet non couverts.
- Hors périmètre de ce jalon : publication et artefact, cache partitionné, navigation, blog, traductions liées, édition conversationnelle et code isolé (jalons 2 à 6). Checkout et mesure non modifiés.

## Ressources

`verify.mjs` utilise des ports libres et une base jetable sous `.data/s21-test-*` ; services arrêtés en fin de test. `browser.mjs` utilise `.data/v2-s21-b/` avec API 4102, administration 5102, storefront 3102 et PostgreSQL 5542, libres au démarrage ; tous ses services sont arrêtés et les ports vérifiés libres à la fin (`portsFreed: true`). Aucun processus d'une autre session n'a été arrêté. La base `.data/v2-s21-b/` est conservée, arrêtée, pour rejouer la recette.
