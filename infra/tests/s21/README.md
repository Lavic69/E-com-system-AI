# Recette S21, jalons 1 et 2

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
