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

---

# Jalons 3 et 4 (S21c) — publication locale, retour arrière et cache

Aucun fichier partagé n'a été modifié. Les points 2 (composition), 3 (secret) et 4 (lanceur) restent à raccorder : la composition principale (`apps/commerce/src/vendure-config.ts`) ne contient toujours pas `PublicationPlugin`, et les recettes S21 passent par `infra/tests/s21/vendure-config.ts`.

## 14. Migration candidate et ordre

- Fichier : `apps/commerce/src/plugins/publication/migrations/1795986493729-SiteRelease.ts`. Générée par `node infra/tests/s21/generate-migration.mjs` sur une base jetable portant les migrations G1 et `SiteEntries`, puis complétée des déclencheurs d'immuabilité (`site_release_reject_change()` sur `site_artifact`, `site_publication`, `site_publication_lease_event`).
- Tables : `site_artifact`, `site_publication`, `site_publication_pointer`, `site_publication_lease_event`. Clés étrangères vers `channel` et entre elles ; aucune table native, S11, S12 ni S20 modifiée.
- Ordre : après `SiteEntries1795982392540` (même dossier, déjà couvert par le motif `plugins/publication/migrations/*.{js,ts}` du point 8). Elle ne dépend pas des migrations S20 et S22.
- Vérifié : application sur la composition G1 (sept migrations) et aucune requête de schéma restante (`pendingSchemaQueries: []`). L'application combinée avec S20 et S22 n'a pas été testée ici.
- La publication **écrit dans `s12_outbox`** : la migration S12 doit être appliquée (elle l'est dans la composition G1).

## 15. Contrat `Publication` (demande d'amendement)

- Constat : le contrat nomme une seule page (`page: VersionedReference`). Une publication de site couvre toute la sélection du canal (pages, navigation, thème, articles, médias), basculée d'un bloc pour rester cohérente.
- Ce qui est enregistré aujourd'hui, valide pour le schéma actuel : `page = { kind: "SiteSelection", id: "channel-<id>", version: <empreinte de la sélection> }`, `cache.pageId = "index"`, expérience et variante à `none`.
- Proposition : soit admettre officiellement `SiteSelection` comme `kind`, soit ajouter un champ `selection` (liste de références versionnées). Appelants : `ReleaseService.switch` (écriture), tout futur lecteur de `site_publication.document` et des événements `site.published` / `site.rolled_back`.
- La clé de cache suit la liste de S02 et y ajoute l'identité du thème (`themeId`) : à reporter dans `CacheDimensions` si le contrat doit décrire la clé réelle.
- Types d'événements nouveaux dans le journal S12 : `site.published` et `site.rolled_back` (source `server`, module `publication`, agrégat `site-publication`, séquence = révision du pointeur). Aucun consommateur n'est fourni.

## 16. Composition Vendure

- `PublicationPlugin` déclare lui-même ses sept entités, son service de publication et la permission `PublishSite` (à attribuer aux rôles qui publient). Il doit rester après `ContentPlugin` et **suppose `OperationsPlugin` configuré** : il lit `OperationsPlugin.options` (identifiant de boutique, marché du canal) et utilise `appendEvent` et le validateur de contrats S12. Sans lui, toute action de publication répond `PUBLICATION_UNAVAILABLE`.
- `storefrontUrl` sert maintenant aussi à la construction : l'API lit `GET <storefrontUrl>/health` pour connaître la version du thème et ce qu'il sait rendre. Le storefront doit donc être démarré pour construire un artefact, et joignable depuis l'API.
- Ne pas renseigner `onReleaseStep` hors recette : c'est le point d'arrêt des tests d'interruption.
- Deux requêtes publiques s'ajoutent à la Shop API (`publishedSite`, `publishedArtifact`) et une requête liée à la session (`storefrontArtifactPreview`).

## 17. Point de protection S51

- `ReleaseService` appelle `ContentPlugin.protection.assertEditable` (le point de protection S11) pour chaque page dont la version publiée changerait, sous verrou de ligne en partage, avant de bouger le pointeur. Il lit la propriété statique `ContentPlugin.protection`, faute d'export du jeton `CONTENT_PROTECTION` par le module de contenu. Proposition : exporter ce fournisseur depuis `ContentPlugin` pour l'injecter.
- S51 devra enregistrer son registre par `ContentPlugin.init({ protection })` et prendre le verrou de la page pour activer ou lever une protection : une publication en cours le fait alors attendre.
- La simulation de recette (`s21_simulated_s51_protection`) vit dans `infra/tests/s21/` et ne doit pas entrer dans la composition principale.

## 18. Storefront, marchés et S20

- Adresses publiques `/<marché>/<langue>/…`, où le marché est le code du canal sans accents. Quand un domaine sera rattaché à un marché, le préfixe pourra disparaître : c'est le seul paramètre `base` du rendu (`renderPublished`).
- Variables inchangées (`STOREFRONT_API_URL`, `STOREFRONT_PORT`, `STOREFRONT_FRAME_ANCESTORS`). Les pages publiques sont aussi affichées en cadre par l'administration (comparaison) : `STOREFRONT_FRAME_ANCESTORS` doit contenir l'origine de l'administration.
- Le cache est propre à chaque processus. Avec plusieurs processus ou un CDN, reprendre la même clé (`cacheKey`) et invalider à la réception de `site.published` / `site.rolled_back`.
- S20 : le bloc produit de la boutique publiée affiche « Commande en ligne bientôt disponible » (`data-checkout="not-connected"`). Le raccordement du panier (requêtes déjà préparées dans `src/checkout.ts`) introduira une audience non publique : ces réponses devront rester hors du cache partagé.
- S22 : aucune mesure n'est émise par les pages publiées.

## 19. Administration et scripts

- Route `/publication`, entrée « Publication » dans la section « Boutique et contenu ». Les listes des jalons 1 et 2 affichent encore « Non publiée » à côté de chaque contenu : les relier à l'état de publication relève d'une retouche de ces écrans.
- `npm run test:s21` lance désormais `verify.mjs` puis `publication.mjs` (aucun changement du manifeste racine). Proposition : ajouter `"test:s21:ui": "node infra/tests/s21/browser-release.mjs"` si la recette graphique doit avoir sa commande.

# Jalon 5 (S21d) — édition par conversation

Base `eff93d7b49fc29e7ad1f9592856d867a83d55335` (`feat/integration/g2` après S21c). Aucun fichier partagé n'a été modifié.

## 20. Migration candidate et ordre

- `apps/commerce/src/plugins/publication/migrations/1795989252468-PageEditProposals.ts`, à ordonner après `SiteRelease1795986493729`. Une table, `page_edit_proposal`, avec clés étrangères vers `channel` et `content_page` (`ON DELETE RESTRICT`).
- Un déclencheur (`page_edit_proposal_frozen`) refuse la suppression, toute modification de ce qui a été proposé (demande, version de base, document, diff, fournisseur, empreinte) et tout changement d'état d'une proposition réglée (`applied`, `refused`, `superseded`).
- Générée par `S21_MIGRATION_NAME=PageEditProposals node infra/tests/s21/generate-migration.mjs` sur le schéma G1 + S21b + S21c, puis déclencheur ajouté à la main. `server.cjs --schema-check` (lancé par `verify.mjs`) ne trouve aucune requête de schéma restante.

## 21. Composition Vendure

- `PublicationPlugin` importe désormais `OperationsPlugin` pour injecter `OperationsService` : l'application d'une proposition passe par `propose`, `approve` puis `executeFromApi` de S12 et par l'adaptateur `ContentActionAdapter` (`content-page` / `content.save`) déjà enregistré par la composition G1. **Sans cet adaptateur, aucune proposition ne peut être appliquée** (`TARGET_ADAPTER_UNAVAILABLE`).
- Nouvelles options : `editProvider` (fournisseur de propositions) et `onEditStep` (point d'arrêt de recette, à ne pas renseigner hors tests).
- **Choix à faire par l'intégrateur** : la composition principale ne fournit aucun `editProvider`. L'écran annonce alors « Aucun fournisseur de modèle n'est configuré ». Pour une démonstration locale, renseigner `editProvider: new SimulatedPageEditProvider()` (`edit-provider.ts`) : c'est une simulation, l'écran et chaque proposition l'affichent comme telle. La configuration de recette `infra/tests/s21/vendure-config.ts` la renseigne par défaut (`S21_EDIT_PROVIDER=simulated|none|paid`).
- Un fournisseur réel implémente `PageEditProvider` (`edit-provider.ts`) : `availability()` (contrôle local, sans appel), `propose(request)`. Un fournisseur déclaré `billing: 'paid'` est refusé avant tout appel dans cette version ; l'autoriser demandera de le faire passer par une connexion et un budget S12 (réserve, reçu, plafond), ce que ce lot ne fait pas.

## 22. Droits

- Demander une proposition : `EditContent`. Consulter : `ReadContent`.
- Approuver et appliquer : `EditContent`, `ProposeOperations`, `ApproveOperations`, `ExecuteOperations` (vérifiés par le service avant toute écriture, puis par S12 lors de la proposition, de l'approbation et de l'exécution). `ReadOperations` permet en plus d'ouvrir le dossier S12 depuis l'écran « Opérations ».
- Les rôles marchands qui doivent approuver reçoivent ces quatre droits. Un compte d'agent S12 est refusé par l'adaptateur de contenu (`CONTENT_AGENT_NOT_ENABLED`) : l'édition par conversation reste humaine dans cette version.

## 23. Administration

- Routes `/conversation` et `/conversation/$id`, entrée « Modifier par conversation » dans « Boutique et contenu ». Le lien « Ouvrir le dossier de page » mène à l'écran S11. Proposition : ajouter depuis le dossier de page S11 un lien vers `/conversation/<id>` (fichier S11, non modifié ici).
- `hasPermissions` du Dashboard Vendure renvoie vrai si **un** des droits listés est présent : l'écran teste donc chaque droit séparément. Les autres écrans qui passent plusieurs droits à la fois sont à relire avec cette règle.

## 24. Scripts

- `npm run test:s21` lance maintenant `verify.mjs`, `publication.mjs` puis `conversation.mjs` (manifeste racine inchangé).
- Proposition : `"test:s21:ui:conversation": "node infra/tests/s21/browser-conversation.mjs"` si la recette graphique doit avoir sa commande.

---

# Jalon 6 (S21e) — code de thème isolé

Numérotation décalée à l'intégration (points 25 à 30) : les points 20 à 24 sont ceux du jalon 5. Aucun fichier partagé n'a été modifié. Modèle de menace et choix : [ISOLATION.md](ISOLATION.md).

## 25. Décision à confirmer par Victor : Deno

Deno `2.9.5` est la couche applicative retenue pour construire le code de thème. Ce n'est pas un paquet npm : ni `package.json` ni `package-lock.json` ne changent. Il n'est requis aujourd'hui que sur la machine qui lance la recette. La décision de le garder pour le futur worker de construction revient à Victor à la validation de la vague. Raisons et alternatives écartées : ISOLATION.md, section 5.

## 26. Composition Vendure : code libre désactivé, aucun réglage

Jalon 6 non clos. `PublicationPlugin.init({ previewSecret, storefrontUrl })` : il n'existe **aucun** réglage de code libre. Le réglage `themeCode.acceptUnprovenSystemIsolation` de l'itération 1 est supprimé.

- **À ne pas faire à l'intégration** : affecter `ThemeCodeService.builder` dans la composition du serveur. Seule `infra/tests/s21/vendure-config.ts` (recette) le fait, avec le bac à sable Deno seul.
- **Raccordement futur** (hors de ce lot) : un constructeur placé derrière une frontière système éprouvée implémente `ThemeCodeBuilder` (`theme-code/sandbox.ts` : `runtime`, `limits`, `probe()`, `build(files, owner)`) et s'affecte à `ThemeCodeService.builder`. Conditions : worker dédié sans secrets ni accès base, confinement réseau et limites mémoire imposés par le système, tentatives d'évasion de `theme-code.mjs` rejouées contre cette frontière. `sandbox.ts` et `bundle.ts` n'ont aucune dépendance Vendure, pour pouvoir être déplacés dans ce worker.
- Nouvelle permission `ApproveThemeCode` (approuver ou retirer le code qui sera publié). Dans l'application, elle ne sert aujourd'hui qu'au retrait. Proposer demande `EditContent` ; consulter, `ReadContent`.
- Nouveau code d'erreur `THEME_CODE_BUSY` (constructeur à capacité), en plus de `THEME_CODE_DISABLED`.

## 27. Migration candidate et ordre

`apps/commerce/src/plugins/publication/migrations/1795989360855-ThemeCode.ts`, après `SiteRelease` : tables `theme_code_proposal`, `theme_code_version`, `theme_code_build`, `theme_code_decision`, et déclencheurs d'immuabilité sur les trois dernières. Générée sur le schéma G1 + S21 (`S21_MIGRATION_NAME=ThemeCode node infra/tests/s21/generate-migration.mjs`) ; `verify.mjs` contrôle qu'aucune requête de schéma ne reste (huit migrations).

## 28. Artefact et contrats

- Le manifeste `site-artifact-1` reçoit un champ **facultatif** `themeCode` (`proposalId`, `version`, `sourceDigest`, `bundleDigest`, `bundle`) et la sélection un élément de type `theme-code`. Sans code approuvé, le champ est absent : le texte et l'empreinte des artefacts existants ne changent pas (vérifié : la même sélection redonne l'artefact d'origine après retrait du code).
- Contrats S02 : aucun fichier modifié. Si le contrat `Publication` doit nommer le code de thème, l'amendement proposé au point 15 peut le porter (`artifact.verificationRefs` contient déjà `theme-code:<empreinte>`).

## 29. Storefront

- Thème `boutique@1.3.0` : `render.ts` place ses trois parties dans l'arbre de mise en page quand l'artefact en porte un ; `code.ts` valide la sortie inerte. `/health` annonce `codeSchemas: ["theme-bundle-1"]` ; la construction d'un artefact avec code est refusée si le storefront ne l'annonce pas.
- Nouvelle adresse `/theme-code/<sha256>.css` (feuille de style du code, servie depuis les artefacts ouverts par ce processus). `theme-code` devient un nom de marché réservé. La politique de sécurité de contenu est inchangée.
- Avec plusieurs processus ou un CDN : la feuille de style n'est connue d'un processus qu'après qu'il a ouvert l'artefact. Prévoir de la servir depuis l'artefact (adresse liée au marché) si le rendu et la feuille peuvent être servis par deux processus différents.

## 30. Administration et scripts

- Routes `/site/code` et `/site/code/$id`, entrée « Code du thème » dans « Boutique et contenu ».
- `npm run test:s21` lance désormais `verify.mjs`, `publication.mjs` puis `theme-code.mjs` (aucun changement du manifeste racine). `theme-code.mjs` exige Deno 2.9.5 sur la machine qui lance les tests : à prévoir dans la CI le jour où elle existe.
- `infra/dev/session.mjs` ne connaît toujours pas S21 ; la recette graphique accepte `S21_FREE_PORTS=1` quand les ports de la session B sont pris.
