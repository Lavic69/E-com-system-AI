# Site de vente

S21, jalon 1 : rendu privé d'une version de page dans le premier thème. Rien n'est encore publié ; la publication, le cache, la navigation et le blog arrivent avec les jalons suivants.

Le serveur n'a aucune dépendance npm : Node 24 exécute directement les fichiers TypeScript (suppression des types). L'architecture prévoit Next.js ; son ajout est une décision de dépendance laissée à l'intégrateur. Le thème est fait de fonctions pures (`src/theme/render.ts`) réutilisables depuis Next.js.

## Lancer

```sh
STOREFRONT_API_URL=http://127.0.0.1:4102 \
STOREFRONT_PORT=3102 \
STOREFRONT_FRAME_ANCESTORS=http://127.0.0.1:5102,http://127.0.0.1:4102 \
node apps/storefront/src/server.ts
```

`STOREFRONT_FRAME_ANCESTORS` liste les origines de l'administration autorisées à afficher l'aperçu dans un cadre. Le processus s'arrête avec SIGTERM ou Ctrl-C.

## Routes

| Route | Réponse |
|---|---|
| `GET /apercu?grant=…` | Vérifie l'autorisation auprès de l'API, la place dans un cookie `HttpOnly` limité à `/apercu/<id>`, puis redirige (303) pour retirer l'autorisation de l'adresse |
| `GET /apercu/<id>` | Rend la version : contenu relu à l'API, prix et stocks lus par la Shop API du canal de la page. `401` sans cookie, `403` lien falsifié ou droits retirés, `409` page modifiée depuis la préparation, `410` lien expiré, `503` API injoignable |
| `GET /health` | Identité du thème |
| `GET /theme/<empreinte>.css` | Feuille de style immuable |
| Toute autre adresse | `404` : aucune version publiée |

Les réponses d'aperçu portent `Cache-Control: private, no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`, une CSP sans script et `X-Theme-Version`.

## Thème et identité de version

`src/theme/manifest.json` nomme le thème, sa version et les schémas de contenu qu'il sait rendre (`local-preview-1`, valeur écrite par S11 dans chaque version). L'identité `boutique@1.0.0+sha256:<16 hex>` est calculée au démarrage sur les fichiers listés dans le manifeste : toute modification du rendu change l'identité. Une version enregistrée pour un autre schéma n'est pas rendue (état « Thème incompatible »).

Le contenu ne contient ni prix ni stock. Une référence produit supprimée ou absente du canal est remplacée par un avertissement, sans prix ; un produit désactivé ou sans variante est signalé comme non vendable sur ce marché.

## Contrôles

```sh
cd apps/storefront
../../node_modules/.bin/tsc -p tsconfig.json
node --test test/*.test.ts
```

Les parcours contre l'API et PostgreSQL réels sont dans `infra/tests/s21/`.
