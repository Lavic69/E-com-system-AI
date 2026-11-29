# Recette S21, jalon 1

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
