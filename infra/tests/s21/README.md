# Recette S21, jalons 1 à 4

Depuis la racine du worktree, dépendances du lockfile présentes, serveur compilé (`npm run build --workspace @ecom/commerce`) :

```sh
npx tsc -p infra/tests/s21/tsconfig.json
node infra/tests/s21/verify.mjs
```

`verify.mjs` crée une session jetable sous `.data/s21-test-*`, avec des ports libres. Il démarre PostgreSQL, l'API composée (configuration G1 + `PublicationPlugin`, voir `vendure-config.ts`) et le storefront, puis prépare deux marchés S10 et importe trois produits par l'import S10. Toutes les actions passent par les API GraphQL réelles ; seule l'expiration d'un bail est forcée en SQL, comme dans les recettes S11 et G1. Les services démarrés sont arrêtés dans `finally`. Rapport : `docs/livraisons/S21/preuves/integration.json`, secrets masqués.

Le secret des autorisations d'aperçu est dérivé du secret de cookie de la session (HKDF, libellé `ecom-storefront-preview-v1`). C'est une solution de recette : l'intégrateur choisit la source du secret.

## Recette graphique bornée

```sh
PLAYWRIGHT_MODULE=/chemin/vers/playwright/index.mjs node infra/tests/s21/browser.mjs
```

Le script utilise la session persistante `.data/v2-s21-b/` et ses ressources : API 4102, administration Vite 5102, storefront 3102, PostgreSQL 5542. Il vérifie qu'elles sont libres, démarre les quatre services, prépare des données fictives au premier lancement, capture les écrans dans `docs/livraisons/S21/preuves/ui/`, puis arrête tout et vérifie la libération des ports. Les identifiants restent dans `.data/v2-s21-b/session.json`, privé.

Playwright est un outil de vérification local, hors des dépendances du dépôt. Chromium ne remplace pas la recette Responsively demandée par le projet.

`vite.config.mts` compose l'administration avec la configuration de recette ; `npx vite build --config infra/tests/s21/vite.config.mts` avec `ECOM_SESSION_FILE` vérifie la compilation de l'extension.

## Jalon 2 (S21b) : navigation, blog, médias et thème

`verify.mjs` contient aussi les six cas S21b (création et modification versionnées, rendu FR/EN, éditeurs concurrents, liens cassés et traductions manquantes, droits). Au démarrage, `server.cjs --schema-check` applique les migrations, dont la candidate `SiteEntries`, et vérifie qu'aucune requête de schéma ne reste.

```sh
PLAYWRIGHT_MODULE=/chemin/vers/playwright/index.mjs node infra/tests/s21/browser-site.mjs
```

Même session et mêmes ressources que `browser.mjs` (`.data/v2-s21-b/`, 4102/5102/3102/5542), données propres (`recipe-state-s21b.json`). Les parcours passent par l'administration : média, article, navigation et thème créés puis modifiés, traduction manquante, lien cassé, conflit, rendus privés. Captures dans `docs/livraisons/S21/preuves/ui-s21b/`. Rejouable : au deuxième passage, navigation et thème existants sont modifiés au lieu d'être créés.

`generate-migration.mjs` régénère la migration candidate sur une base jetable (sortie dans un dossier temporaire, à comparer avec `apps/commerce/src/plugins/publication/migrations/`).

## Jalons 3 et 4 (S21c) : publication locale, retour arrière et cache

```sh
node infra/tests/s21/publication.mjs
```

Lancé aussi à la fin de `verify.mjs`, donc par `npm run test:s21`. Session jetable `.data/s21-test-*` et ports libres. Treize cas contre l'API, PostgreSQL et le storefront réels : refus sans permission, bail de publication, première publication, aperçu privé du candidat, deux marchés et deux versions servis depuis le cache avec retour arrière et comparaison des tables de commandes et de paiements, clés de cache fautives détectées, échec de construction, conflit de version, point de protection S51, interruption avant puis après la bascule. Rapport : `docs/livraisons/S21/preuves/publication.json` ; manifestes des artefacts : `preuves/artefacts/`.

Ce que la configuration de recette ajoute à la composition (`vendure-config.ts`), et qui n'existe pas en production :

- **Simulation de S51** : la table `s21_simulated_s51_protection` tient lieu de registre d'expériences. Elle prouve que le point de protection est appelé ; ce n'est pas S51.
- **Interruption** : avec `S21_KILL_AT=before-commit` ou `after-commit`, l'API se tue (`SIGKILL`) à cette étape de la prochaine bascule (`startApi(session, { killAt })`).
- **Paiement fictif** de Vendure (`dummyPaymentHandler`), pour créer une vraie commande payée localement.

Le contrôle des fuites entre contextes (`apps/storefront/test/leaks.ts`) est le même dans les tests du storefront, où l'API est remplacée, et ici, où elle est réelle. Il est rejoué avec quatre clés de cache fautives pour vérifier qu'il échoue.

```sh
rm -rf .data/v2-s21-b   # la recette graphique part d'une base vide
PLAYWRIGHT_MODULE=/chemin/vers/playwright/index.mjs node infra/tests/s21/browser-release.mjs
```

Écran « Publication » de l'administration et boutique publiée, aux quatre dimensions. Captures dans `docs/livraisons/S21/preuves/ui-s21c/`. `browser.mjs` et `browser-site.mjs` utilisent la même session : les trois recettes graphiques ne se rejouent pas sur la même base.

## Jalon 5 (S21d) : édition par conversation

```sh
node infra/tests/s21/conversation.mjs
```

Lancé aussi à la fin de `verify.mjs`. Session jetable `.data/s21-test-*`, supprimée en fin de test. Quatorze cas contre l'API, PostgreSQL et le storefront réels : demande, proposition et diff ; approbation liée à l'empreinte ; application par une action S12 et rendu privé de la nouvelle version ; approbations rejouées et simultanées ; page modifiée par un autre éditeur ; droits ; demande non comprise ; trois interruptions (`SIGKILL`) avant, pendant et après l'exécution S12 ; page modifiée entre l'approbation et l'exécution ; fournisseur payant puis absent. Rapport : `docs/livraisons/S21/preuves/conversation.json`.

Ce que la configuration de recette ajoute :

- **Fournisseur** : `S21_EDIT_PROVIDER=simulated` (défaut, `SimulatedPageEditProvider`, simulation déterministe), `none`, ou `paid` (fournisseur payant fictif qui écrit dans `S21_PROVIDER_CALL_LOG` s'il est appelé ; le test vérifie que ce fichier n'existe pas).
- **Interruptions** : `S21_KILL_AT=edit-before-execute` (approbation validée, exécution S12 non commencée), `edit-apply` (version S11 écrite dans la transaction S12, non validée ; l'adaptateur de contenu est enveloppé pour la recette seulement), `edit-after-execute` (exécution S12 validée, proposition pas encore notée).

```sh
rm -rf .data/v2-s21-b
PLAYWRIGHT_MODULE=/chemin/vers/playwright/index.mjs node infra/tests/s21/browser-conversation.mjs
```

Écran « Modifier par conversation » aux quatre dimensions, ressources v2-s21-b. Captures dans `docs/livraisons/S21/preuves/ui-s21d/`.
