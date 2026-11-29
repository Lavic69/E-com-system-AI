# Résultat S21 — jalons 1 et 2 : rendu privé, navigation, blog, médias et thème

29 novembre 2026. Jalon 2 (S21b) : le marchand crée et modifie depuis l'administration la navigation, les articles du blog, les médias et les réglages du thème de sa boutique, en français et en anglais, avec versions, baux et détection de conflit comme les pages S11. Il les retrouve dans le rendu privé du storefront. Un lien vers une page, un article ou un produit absent est refusé avant enregistrement ; une traduction manquante est signalée. Rien n'est publié. Les jalons 3 à 6 restent à réaliser.

| Traçabilité | Valeur |
|---|---|
| branche | `timon/task/6b1f03e8-ff2b-414e-bf78-e962cfeb5088` |
| base_sha | `711511379f32bdca06307f95541f931d1c8ef5b5` (`feat/integration/g2` : jalon 1 S21, S20 et S22 intégrés) |
| répertoire | worktree Timon de la tâche |
| commits | un commit de livraison S21b sur la base (`git log 7115113..HEAD`) |
| push | non effectué |
| destination_integration | intégrateur de la vague V2 (`feat/integration/g2`), puis `main` |
| tests | voir « Jalon 2 — vérifications » |
| raccordements | [RACCORDEMENTS.md](RACCORDEMENTS.md), section « Jalon 2 » |
| limites | voir « Jalon 2 — limites » ; recette Responsively : **Validation UI en attente** |

## Jalon 2 — réalisation

**Modèle (`apps/commerce/src/plugins/publication/site.entity.ts`, `site-document.ts`).** Une entrée de site (`site_entry`) par navigation, article, média ou réglages de thème d'un canal, avec la même mécanique que `content_page` : `revision` pour la détection de conflit, `headVersion`, bail (`leaseHolder`, `fencingToken`, `expiresAt`) et journal de baux (`site_lease_event`). Chaque enregistrement crée une version immuable (`site_entry_version` : document, empreinte, schéma `site-<type>-1`, état brouillon ou validée, avertissements de traduction), protégée en base par déclencheur comme les versions S11.

**Une seule source par version.** Les documents ne contiennent que des identifiants : la navigation pointe vers des pages S11 (une par langue), des articles ou des produits ; l'article et le thème pointent vers des médias ; le média pointe vers une image de la bibliothèque Vendure. Aucun titre, adresse, texte alternatif, prix ni stock n'est recopié. Le rendu résout chaque référence au moment de l'affichage et liste dans son pied les versions utilisées (navigation, réglages, médias).

**Documents par type.**

| Type | Contenu versionné | Contrôles |
|---|---|---|
| Navigation | 20 liens au plus : libellé par langue, cible page (une page S11 par langue), article ou produit | page absente ou d'une autre langue, article absent, produit supprimé ou hors canal : bloquant ; libellé ou page manquant dans une langue du canal, article lié non traduit : signalé |
| Article | couverture (média), puis par langue : adresse, titre, chapô, blocs texte, média, produit | média ou produit absent : bloquant ; adresse déjà prise dans la langue : bloquant ; langue du canal absente : signalé |
| Média | image de la bibliothèque, texte alternatif et légende par langue | image absente du canal ou non image : bloquant ; langue absente : signalé |
| Thème | accent (`encre`, `foret`, `terre`, `prune`), typographie (`sans`, `serif`), logo (média), pied de page par langue | logo absent : bloquant ; valeur hors des préréglages : refusée ; langue absente : signalé |

Les langues attendues sont celles du canal (`availableLanguageCodes`) ; une langue hors canal est refusée. Les réglages du thème sont des préréglages implémentés par le thème : aucune couleur ni CSS libre ne passe dans le contenu, ce qui garde la CSP du storefront sans style en ligne.

**API Admin (`publication.plugin.ts`, `site.service.ts`).** `siteEntries`, `siteEntry`, `checkSiteDocument` (droit `ReadContent`) ; `createSiteEntry`, `acquireSiteLease`, `renewSiteLease`, `releaseSiteLease`, `saveSiteVersion` (droit `EditContent`) ; `issueArticlePreview` (droit `ReadContent`). Droits et canal suivent S11. Règles d'écriture :
- `checkSiteDocument` renvoie la liste des constats (code, chemin, langue, message, bloquant) sans rien écrire : c'est le signalement avant enregistrement ;
- création ou enregistrement avec un constat bloquant : refus `SITE_LINK_BROKEN`, `SITE_MEDIA_MISSING` ou `SITE_SLUG_TAKEN`, constats dans `extensions.issues`, aucune ligne écrite ;
- traduction manquante : brouillon accepté (constats gardés dans la version), validation refusée `SITE_TRANSLATION_MISSING` ;
- révision dépassée `TARGET_VERSION_CHANGED`, bail tenu par un autre `EDIT_RESERVED`, bail perdu ou remplacé `EDIT_LEASE_LOST`, toujours sous verrou de ligne PostgreSQL.

**Rendu privé.** L'autorisation d'aperçu porte désormais `kind` (`page` ou `article`) et `languageCode`. L'aperçu d'une page S11 reçoit en plus le cadre du site (`site`) : navigation « principale » et réglages « boutique » du canal dans leur dernière version, résolus dans la langue de la page, avec l'état de chaque lien (`ok`, `broken`, `untranslated`) et les médias utilisés. L'aperçu d'un article rend une version dans une langue choisie, avec le même échange lié à la session d'administration que le jalon 1 ; une révision dépassée ne rend rien (`stale`). Les liens de navigation mènent aux adresses de la future boutique publiée (`/fr/<page>`, `/fr/blog/<article>`, `/fr/produits/<produit>`), qui répondent 404 tant que rien n'est publié.

**Storefront et thème.** Thème `boutique@1.1.0` : il déclare les schémas `local-preview-1` et `site-article-1`, les réglages `site-theme-1` et ses préréglages. En-tête avec logo et navigation, accent et typographie par classes, chapô et couverture d'article, pied de page traduit. Lien cassé ou non traduit : non affiché, avertissement dans le bandeau d'aperçu. Article sans la langue demandée : `422` « Traduction EN manquante », aucun texte d'une autre langue. Réglage inconnu du thème : présentation par défaut et avertissement.

**Connexion S20.** `apps/storefront/src/checkout.ts` prépare les requêtes du parcours d'achat (`addItemToOrder`, `checkoutQuote`, `reserveCheckout`) et le contexte de marché. L'aperçu ne les appelle pas : le bloc produit affiche « Achat désactivé dans l'aperçu privé », sans bouton, formulaire ni confirmation. Un test vérifie qu'aucun achat n'est présenté comme réussi.

**Administration (`apps/dashboard/src/extensions/publication/site*.tsx`).** Quatre entrées dans « Boutique et contenu » : Navigation, Blog, Médias de la boutique, Thème. Pour chacune : liste, création, écran d'édition avec réservation (réserver, renouveler, libérer), éditeur propre au type (champs par langue côte à côte ; une langue laissée vide est une traduction absente), bouton « Vérifier les liens et traductions », enregistrement en brouillon ou validé, historique des versions et comparaison avant/après, rendu privé dans un cadre (article en FR ou EN ; navigation, thème et média autour d'une page choisie). Les erreurs d'enregistrement s'affichent sous les boutons, avec les constats ; un conflit garde la saisie et propose de reprendre la dernière version.

## Jalon 2 — vérifications

| Commande | Résultat | Preuve |
|---|---|---|
| `npm run typecheck` (commerce, Dashboard, storefront) | réussi | `preuves/typecheck.txt` |
| `npm run build` (avec `ECOM_SESSION_FILE` de la session `v2-s21-b`) | réussi | `preuves/build.txt` |
| Build Dashboard composé S21 (`infra/tests/s21/vite.config.mts`) | réussi, écrans S21b présents dans le bundle | `preuves/dashboard-build-s21.txt` |
| `npm run test:storefront` (équivalent `node --test` dans `apps/storefront`) | **14/14** (9 du jalon 1, 5 nouveaux) | `preuves/storefront-tests.txt` |
| `node infra/tests/s21/verify.mjs` (`npm run test:s21`), API Vendure et PostgreSQL réels | **18/18** (12 du jalon 1, 6 nouveaux) | `preuves/verify.txt`, `preuves/integration.json` |
| `npm run test:s11` (non-régression) | **19/19** | `preuves/test-s11.txt` (résumé), `preuves/s11-integration.json` |
| `infra/tests/s21/browser-site.mjs`, Chromium isolé, ressources v2-s21-b, base neuve | **10 parcours, 48 captures**, débordement horizontal nul, aucune erreur de page, toutes les images chargées | `preuves/ui-s21b/browser.json`, `preuves/ui-s21b/*.png` |

Les six scénarios réels du jalon 2 couvrent :
1. Canal Belgique en `fr` et `en`, une page S11 dans chaque langue.
2. Média, article, navigation et réglages créés puis modifiés : deux versions chacun (brouillon puis validée), parents chaînés, schémas, empreintes distinctes ; traduction manquante consignée dans la version brouillon ; `UPDATE` et `DELETE` d'une version refusés par PostgreSQL ; documents de navigation et de thème sans titre, adresse ni texte alternatif recopiés, article sans prix ni stock ; journal des baux.
3. Rendu privé FR et EN de la page : liens `/fr/notre-table`, `/fr/blog/…`, `/fr/produits/…` puis `/en/our-table`, `/en/blog/…`, accent et typographie, logo servi par le serveur de médias (`image/png`), pied de page de la langue, versions rendues listées ; article FR et EN avec couverture, légende et prix du catalogue ; une nouvelle version de navigation apparaît au rendu suivant du même aperçu.
4. Deux éditeurs sur la même navigation : réservation refusée au second (`EDIT_RESERVED`) ; deux enregistrements simultanés avec la même révision : un seul aboutit, l'autre reçoit `TARGET_VERSION_CHANGED` ; le second éditeur, resté sur l'ancienne révision, est refusé à la réservation puis à l'enregistrement ; bail expiré et repris par le premier : l'ancien bail ne peut plus écrire (`EDIT_LEASE_LOST`). Une seule version ajoutée, celle du premier éditeur ; baux des deux comptes tracés.
5. Liens cassés et traductions : `checkSiteDocument` signale page absente, page d'une autre langue, produit supprimé, article absent (bloquants, avec chemin et langue) et libellé ou page EN manquants (non bloquants) ; enregistrement et création refusés `SITE_LINK_BROKEN` sans ligne écrite ; validation refusée `SITE_TRANSLATION_MISSING`, brouillon accepté avec ses constats ; lien non traduit absent du rendu EN avec avertissement ; produit supprimé après enregistrement : lien retiré du rendu et signalé ; logo et image absents `SITE_MEDIA_MISSING` ; adresse d'article en double `SITE_SLUG_TAKEN` ; couleur libre et langue hors canal refusées ; article sans anglais rendu en EN : `422` sans texte français.
6. Droits et isolement : lecteur sans `EditContent` refusé, autre canal `CONTENT_NOT_FOUND`, aucune requête de site dans la Shop API, adresses publiques en 404.

Le démarrage vérifie aussi qu'après les six migrations TypeORM n'a plus aucune requête de schéma à exécuter (`pendingSchemaQueries: []`) : la migration candidate décrit exactement les entités.

La recette graphique `browser-site.mjs` passe par l'administration Vite (5102) pour créer et modifier média, article, navigation et réglages, signaler la traduction anglaise manquante d'un article, refuser un lien cassé, afficher un conflit provoqué par un autre éditeur puis reprendre la dernière version, et préparer les rendus privés. Captures aux quatre dimensions 1440×900, 1024×768, 390×844 et 360×800 : écrans média, article (avec rendu), navigation, thème (avec rendu), liste du blog, storefront page FR, page EN, article FR et article EN. Captures d'état à 1440 et 390 : traduction manquante, lien cassé, conflit, listes. Trois défauts vus sur les captures ont été corrigés puis vérifiés : images (logo, couverture) cassées faute d'URL absolue, corrigé en exposant l'`Asset` à l'intercepteur du serveur de médias ; message d'échec d'enregistrement affiché hors de vue, déplacé sous les boutons ; captures d'état sans le message visible, cadrées sur lui.

## Jalon 2 — chemins

- `apps/commerce/src/plugins/publication/` : `site.entity.ts`, `site-document.ts`, `site.service.ts`, `migrations/1795982392540-SiteEntries.ts` (candidate) ; `publication.plugin.ts`, `publication.service.ts`, `preview-grant.ts` modifiés.
- `apps/dashboard/src/extensions/publication/` : `site.tsx`, `site-editors.tsx`, `site-types.ts` ; `index.tsx` (routes), `style.css` modifiés.
- `apps/storefront/` : `src/checkout.ts` ; types, vue, aperçu, API, thème (manifeste 1.1.0, rendu, CSS, libellés), tests modifiés.
- `infra/tests/s21/` : `verify.mjs` (6 cas), `browser-site.mjs`, `generate-migration.mjs`, contrôle de schéma dans `server.cjs` et `harness.mjs`, migration ajoutée dans `vendure-config.ts`.
- `docs/livraisons/S21/` : ce compte rendu, raccordements, preuves.

Contrats S02 : aucun changement. Migration : une candidate, trois tables. Dépendances : aucune.

## Jalon 2 — simulations et accès

- Aucune simulation dans les parcours : pages, produits, images, versions, baux, rôles et canaux sont réels. L'expiration d'un bail est forcée en SQL, comme dans S11 et le jalon 1. L'image de recette est un PNG généré localement.
- S20 n'est pas appelé : son plugin n'est pas dans la composition G1 utilisée par la recette. Les requêtes de `checkout.ts` ne sont pas validées contre le schéma S20.
- Playwright vient du cache npx local, hors dépôt (`PLAYWRIGHT_MODULE`).
- `node_modules` racine et Dashboard du worktree sont des liens symboliques vers le dépôt principal, non versionnés ; aucune installation.
- `npm run test:s11` réécrit la preuve suivie de S11 : elle a été restaurée (`git checkout HEAD -- docs/livraisons/S11/preuves/integration.json`) et la preuve de ce lot copiée dans `preuves/s11-integration.json`. `preuves/test-s11.txt` est le résumé des cas de ce rapport, pas la sortie brute.

## Jalon 2 — limites

- **Validation UI en attente** dans Responsively App : aucun créneau graphique attribué pour cette tâche autonome. Écrans à vérifier : `/dashboard/site/navigation`, `/dashboard/site/navigation/<id>` (réservation, liens, vérification, lien cassé, conflit, historique, rendu), `/dashboard/site/article` et `/dashboard/site/article/nouveau`, `/dashboard/site/article/<id>` (traduction manquante, rendus FR et EN), `/dashboard/site/media/nouveau` et `/dashboard/site/media/<id>`, `/dashboard/site/theme/<id>` ; storefront `/apercu/<id>` pour une page FR, une page EN, un article FR, un article EN, un article sans traduction. Dimensions : 1440×900, 1024×768, 390×844, 360×800. Les captures Chromium ne remplacent pas cette recette.
- Le rendu prend toujours la **dernière version** de la navigation, des réglages et des médias, brouillons compris : c'est un aperçu de travail. Choisir les versions publiées (sélection, artefact) relève du jalon 3. Il n'existe pas encore de sélection pour ces contenus.
- Une seule navigation (« principale ») et un seul jeu de réglages (« boutique ») sont rendus par canal ; d'autres identifiants sont conservés mais non affichés (l'écran le dit).
- Le contrôle des liens porte sur l'existence et la langue de la cible au moment de la vérification et de l'enregistrement. Une cible supprimée ensuite est signalée au rendu, pas dans l'historique.
- Les pages S11 ne peuvent pas être supprimées ; le cas « page supprimée » est donc couvert par une page absente du canal.
- La protection d'expérience S51 (`ContentProtection`) ne s'applique qu'aux pages S11 ; navigation, articles, médias et thème n'ont pas de point de protection (raccordement proposé).
- Sélecteur de produit par identifiant dans la navigation et les articles (pas de recherche) ; médias choisis parmi les 60 dernières images de la bibliothèque.
- Non testés : Safari, appareils réels, audit d'accessibilité complet, lecteur d'écran.

## Jalon 2 — ressources

`verify.mjs` : base jetable `.data/s21-test-*` sur ports libres, supprimée après exécution. `browser-site.mjs` : `.data/v2-s21-b/` avec API 4102, administration 5102, storefront 3102, PostgreSQL 5542, libres au démarrage ; services arrêtés et ports vérifiés libres à la fin (`portsFreed: true`). La base `v2-s21-b` est conservée, arrêtée, pour rejouer la recette. Aucun processus d'une autre session n'a été arrêté.

---

## Jalon 1 (livré précédemment, inchangé sauf mention)

Les fichiers du jalon 1 ont évolué avec le jalon 2 (autorisation d'aperçu avec `kind` et `languageCode`, thème 1.1.0, nombre de migrations attendu par `verify.mjs`) ; ses douze cas réels restent dans `verify.mjs` et passent. Les captures `preuves/ui/` datent du jalon 1 et n'ont pas été rejouées (`browser.mjs` inchangé).

### Réalisation

**Édition.** L'édition structurée reste celle de S11 : blocs texte, média et référence produit, versions immuables, baux et sélection. Le jalon n'ajoute pas de second éditeur. L'écran S21 relit les pages, versions et baux par les requêtes S11 et renvoie vers le dossier de page pour les modifier.

**API (`apps/commerce/src/plugins/publication/`).**
- `issueStorefrontPreview(pageId, version, expectedRevision)` (Admin API, droit `ReadContent`) contrôle la page dans le canal actif par `ContentService.detail`, refuse une révision dépassée (`TARGET_VERSION_CHANGED`) et signe une autorisation HMAC-SHA256 de dix minutes. Elle porte la page, la version, le canal, le compte et la révision, sans aucun contenu.
- **L'autorisation seule ne donne accès à rien** (correctif de revue, itération 2). Le storefront ne l'accepte qu'au terme d'un échange lié à la session d'administration de son auteur :
  1. `/apercu?grant=…` tire un nonce, le garde dans un cookie `HttpOnly` du navigateur et redirige vers l'API avec l'autorisation et le condensat SHA-256 du nonce ;
  2. `GET /storefront-preview/authorize` (route REST du plugin, sur l'origine de l'API) lit le cookie de session de l'administration, exige une session créée sur l'Admin API et appartenant au compte émetteur, puis renvoie au storefront un code HMAC (préfixe `sfb1`, distinct des autorisations `sfp1`) qui lie l'autorisation, l'identifiant de cette session et le condensat du nonce. Sans session : « Connexion requise » ; autre compte : « Aperçu d'un autre compte » ;
  3. le storefront vérifie le code avec le nonce de son cookie, puis garde autorisation, code et nonce dans le cookie d'aperçu.
- `storefrontPreview(grant, code, nonce)` (Shop API, appelée par le serveur du storefront) exige les trois. À chaque rendu, l'API vérifie les deux signatures, que le nonce correspond au condensat, que la session d'administration liée existe toujours, n'est ni expirée ni invalidée et appartient à l'émetteur (une déconnexion coupe donc l'aperçu), puis le serveur recharge le compte émetteur avec ses rôles, recrée son contexte dans le canal et refait le contrôle `ReadContent` de S11. Un rôle retiré coupe l'accès au rendu suivant. Si la révision a changé, la réponse ne contient aucun contenu (`state: stale`). Elle donne l'état du bail selon l'horloge PostgreSQL, et l'existence de chaque référence produit ou média dans le canal.
- Aucun prix ni stock ne transite par ce module.

**Storefront (`apps/storefront/`).** Serveur Node 24 sans dépendance. Il mène l'échange ci-dessus, garde le résultat dans un cookie `HttpOnly`, `SameSite=Lax`, limité à `/apercu/<id>`, et retire autorisation et code de l'adresse par des redirections. À chaque affichage, il relit l'aperçu, puis les produits par la Shop API du canal de la page (`priceWithTax`, `currencyCode`, `stockLevel`). Les réponses sont privées (`no-store`, `noindex`), sans script, et toute autre adresse répond 404 : aucun brouillon n'est public. Le détail des routes est dans le [README](../../../apps/storefront/README.md).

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
| URL complète du lien ouverte sans session d'administration | `401` « Connexion requise », aucun contenu, aucun cookie d'aperçu posé |
| Lien ouvert par un autre compte connecté | `403` « Aperçu d'un autre compte », aucun contenu |
| Adresse de retour (code) rejouée sans le nonce, ou avec le nonce d'un autre navigateur | `401`, aucun contenu |
| Déconnexion du marchand, cookie d'aperçu conservé | `401` « Session terminée » au rendu suivant |
| Anonyme sans cookie, lien falsifié, autre secret, expiré, droits retirés | `401`, `403`, `403`, `410`, `403` sans contenu |

### Vérifications

| Commande | Résultat | Preuve |
|---|---|---|
| `npm run typecheck` (commerce + Dashboard, extension incluse) | réussi | `preuves/typecheck.txt` |
| `tsc -p apps/storefront/tsconfig.json` et `node --test` storefront | réussi, **9/9** (dont l'étape 1 de l'échange : nonce gardé, défi seul transmis, refus sans liaison) | `preuves/storefront-tests.txt` |
| `npx tsc -p infra/tests/s21/tsconfig.json` | réussi | — |
| `npm run build` (avec `ECOM_SESSION_FILE` d'une session de recette ; le défaut `.data/v0-s00-a` est absent du worktree) | réussi | `preuves/build.txt` |
| Build Dashboard composé S21 (`infra/tests/s21/vite.config.mts`) | réussi, extension présente dans le bundle | `preuves/dashboard-build-s21.txt` |
| `node infra/tests/s21/verify.mjs`, API Vendure et PostgreSQL réels | **12/12** | `preuves/integration.json`, `preuves/verify.txt` |
| `npm run test:s11` (non-régression) | **19/19** | `preuves/test-s11.txt`, `preuves/s11-integration.json` |
| `infra/tests/s21/browser.mjs`, Chromium isolé, ressources v2-s21-b | **17 parcours, 28 captures**, débordement horizontal mesuré nul, aucune erreur de page | `preuves/ui/browser.json`, `preuves/ui/*.png` |

Les douze scénarios réels couvrent : démarrage sur la composition G1 avec cinq migrations inchangées ; identité de thème stable après redémarrage ; page Belgique avec produit importé par S10 rendue à 12,90 € et « En stock », valeurs identiques à la Shop API, sans prix ni stock dans le document stocké ; page États-Unis à 15,90 $ en anglais ; prix passé à 14,90 € et stock à 0, rendu suivant à jour sans nouvelle version ni changement d'empreinte ; refus anonymes et falsifications (adresse publique, cookie d'un autre aperçu, charge modifiée, autre secret, expiration, Admin API sans session, code d'erreur inconnu non repris) ; **URL complète du lien ouverte par un client sans session : `303 → 303 → 401`, refus `PREVIEW_LOGIN_REQUIRED` de l'API, aucun contenu à aucune étape, aucun cookie d'aperçu** ; adresse de retour rejouée sans nonce et avec le nonce d'un autre navigateur, appel serveur avec un mauvais nonce, code correctement signé désignant une session inexistante (`PREVIEW_SESSION_ENDED`), puis cas positif avec le bon nonce ; droits relus à chaque rendu (rôle retiré, page d'un autre canal, lecteur sans `ReadContent`), lien d'un membre ouvert par l'administrateur et inversement (`403`), déconnexion du membre puis rendu refusé avec le cookie conservé (`401`) ; conflit de version ; bail expiré ; référence supprimée et produit désactivé ; API injoignable.

La recette graphique a capturé, aux quatre dimensions 1440×900, 1024×768, 390×844 et 360×800 : liste des pages, écran de rendu avec le cadre, storefront Belgique et États-Unis. Elle a aussi capturé le conflit dans l'administration (1440, 390), la référence supprimée (1440, 360), le bail expiré et l'aperçu périmé (1440, 390), l'accès anonyme (390 : URL complète du lien ouverte dans un navigateur sans session, « Connexion requise ») et le cadre en largeur mobile. Le cadre de l'administration passe par l'échange complet (storefront 3102 → API 4102 → storefront) avec la session ouverte dans l'administration Vite 5102, et les captures storefront directes se font dans un contexte connecté à l'Admin API. Deux défauts vus sur les captures ont été corrigés puis vérifiés : sélecteur de version vide avant ouverture (libellés fournis à Base UI) et message de conflit placé sous la ligne de flottaison (déplacé au-dessus du bouton).

Observation : le stock d'un marché dépend des emplacements de son canal. Dans la recette graphique, la carafe est « En stock » en Belgique (stock à l'entrepôt belge) et « Out of stock » aux États-Unis (aucun stock à l'entrepôt américain). C'est la valeur de la Shop API, pas un défaut du rendu.

### Chemins

- `apps/commerce/src/plugins/publication/` : `preview-grant.ts`, `publication.service.ts`, `publication.plugin.ts`.
- `apps/dashboard/src/extensions/publication/` : `index.tsx`, `style.css`.
- `apps/storefront/` : `package.json`, `tsconfig.json`, `README.md`, `src/` (serveur, client API, vue, aperçu, thème), `test/`.
- `infra/tests/s21/` : configuration composée, serveur, harnais, `verify.mjs`, `browser.mjs`, configuration Vite, README.
- `docs/livraisons/S21/` : ce compte rendu, raccordements, preuves.

Contrats : aucun changement. Migrations : aucune. Nouvelles dépendances : aucune.

### Simulations et accès

- Aucune simulation dans le parcours : produits, prix, stocks, pages, versions, baux, rôles et canaux sont réels. L'expiration du bail est forcée en SQL, comme dans S11/G1.
- Secret d'aperçu dérivé du secret de cookie de session (recette) ; source définitive à choisir par l'intégrateur.
- Playwright vient du cache npx local, hors dépôt (`PLAYWRIGHT_MODULE`).
- `node_modules` racine et Dashboard du worktree sont des liens symboliques vers le dépôt principal, créés pour exécuter les contrôles sans installation. Ils ne sont pas versionnés.
- `npm run test:s11` réécrit `docs/livraisons/S11/preuves/integration.json` (fichier suivi de S11). Après chaque exécution, ce fichier est restauré à son état versionné (`git checkout HEAD -- docs/livraisons/S11/preuves/integration.json`) ; la preuve de non-régression propre à ce lot est copiée dans `preuves/s11-integration.json`. Raccordement proposé : rendre le chemin de sortie de S11 paramétrable.

### Limites

- **Validation UI en attente** dans Responsively App : aucun créneau graphique attribué ni accès au contrôle de l'ordinateur pour cette tâche autonome. Écrans à vérifier : `/dashboard/storefront` (liste), `/dashboard/storefront/<id>` (choix de version, préparation, cadre, bouton « Mobile 390 px », conflit et rechargement), storefront `/apercu/<id>` (page Belgique, page États-Unis, référence retirée, bail expiré, aperçu périmé, accès anonyme). Dimensions : 1440×900, 1024×768, 390×844, 360×800. Les captures Chromium ne remplacent pas cette recette.
- Storefront sans Next.js (non installé ; décision de dépendance à l'intégrateur).
- Garantie obtenue : un aperçu ne s'affiche que dans le navigateur qui a mené l'échange avec la session d'administration de son auteur, tant que cette session existe, que le compte garde `ReadContent` dans le canal et au plus dix minutes. L'autorisation et le code restent sans état côté serveur (pas de révocation individuelle avant expiration autrement que par déconnexion ou retrait de droits). Quiconque détient le cookie d'aperçu du navigateur du marchand (accès à son poste ou à son profil) voit l'aperçu, comme il verrait l'administration.
- La garantie repose sur le cookie de session de l'administration (`tokenMethod` avec `cookie`) envoyé lors de la navigation vers l'API : administration, API et storefront doivent rester sur le même site en déploiement (voir raccordements). Un compte connecté uniquement par jeton porteur, sans cookie, ne peut pas ouvrir d'aperçu.
- La session d'administration est relue en base à chaque rendu (une requête de plus par affichage).
- Non testés de bout en bout : bloc média (couvert par le code et la recette S11 pour l'aperçu admin), refus `PREVIEW_UNAVAILABLE` sans secret (relu, non exécuté), schéma de thème incompatible (test unitaire seulement, une version stockée ne peut pas être modifiée). Safari, appareils physiques et audit d'accessibilité complet non couverts.
- Hors périmètre de ce jalon : publication et artefact, cache partitionné, navigation, blog, traductions liées, édition conversationnelle et code isolé (jalons 2 à 6). Checkout et mesure non modifiés.

### Ressources

`verify.mjs` utilise des ports libres et une base jetable sous `.data/s21-test-*` ; services arrêtés en fin de test. `browser.mjs` utilise `.data/v2-s21-b/` avec API 4102, administration 5102, storefront 3102 et PostgreSQL 5542, libres au démarrage ; tous ses services sont arrêtés et les ports vérifiés libres à la fin (`portsFreed: true`). Aucun processus d'une autre session n'a été arrêté. La base `.data/v2-s21-b/` est conservée, arrêtée, pour rejouer la recette.
