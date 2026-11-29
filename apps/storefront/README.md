# Site de vente

S21, jalons 1 à 4 : rendu privé d'une version de page ou d'article dans le thème `boutique`, puis boutique publiée localement, servie depuis l'artefact que désigne le pointeur publié de chaque marché, avec un cache de rendus partitionné. Aucun domaine public ni déploiement.

Le serveur n'a aucune dépendance npm : Node 24 exécute directement les fichiers TypeScript (suppression des types). L'architecture prévoit Next.js ; son ajout est une décision de dépendance laissée à l'intégrateur. Le thème est fait de fonctions pures (`src/theme/render.ts`) réutilisables depuis Next.js.

## Lancer

```sh
STOREFRONT_API_URL=http://127.0.0.1:4102 \
STOREFRONT_PORT=3102 \
STOREFRONT_FRAME_ANCESTORS=http://127.0.0.1:5102,http://127.0.0.1:4102 \
node apps/storefront/src/server.ts
```

`STOREFRONT_PUBLIC_API_URL` (facultatif, défaut `STOREFRONT_API_URL`) est l'adresse de l'API telle que le navigateur du marchand l'atteint. `STOREFRONT_FRAME_ANCESTORS` liste les origines de l'administration autorisées à afficher l'aperçu dans un cadre. Le processus s'arrête avec SIGTERM ou Ctrl-C.

## Routes

| Route | Réponse |
|---|---|
| `GET /apercu?grant=…` | Étape 1. Ne rend rien. Tire un nonce aléatoire, le garde avec l'autorisation dans un cookie `HttpOnly` limité à `/apercu/<id>` (5 min au plus), puis redirige (303) vers `<API>/storefront-preview/authorize` avec l'autorisation et le condensat SHA-256 du nonce. `403` forme invalide, `410` expirée |
| `GET <API>/storefront-preview/authorize` | Étape 2, sur l'origine de l'API où vit le cookie de session de l'administration. Exige une session créée sur l'Admin API, du compte qui a préparé l'aperçu. Redirige vers l'étape 3 avec un code signé lié à ce nonce et à cette session, sinon vers `/apercu/refus?erreur=…` |
| `GET /apercu/<id>/retour?code=…` | Étape 3. Vérifie code, nonce du cookie et autorisation auprès de l'API, remplace le cookie du nonce par le cookie d'aperçu (autorisation, code, nonce), puis redirige vers `/apercu/<id>`. Sans le cookie du navigateur d'origine : `401` |
| `GET /apercu/refus?erreur=…` | État lisible du refus : `401` « Connexion requise », `403` « Aperçu d'un autre compte », lien invalide ou expiré. Les codes inconnus ne sont pas repris |
| `GET /apercu/<id>` | Rend la version (page ou article). À chaque affichage, l'API vérifie l'autorisation, le code, le nonce, que la session d'administration existe toujours et que le compte garde ses droits ; prix et stocks lus par la Shop API du canal de la page. `401` sans cookie ou session terminée, `403` lien falsifié ou droits retirés, `409` page modifiée depuis la préparation, `410` lien expiré, `503` API injoignable |
| `GET /apercu/<id>/site/<langue>/…` | Rendu privé d'un artefact, publié ou non (comparaison avant publication). Même liaison à la session d'administration, jamais mis en cache |
| `GET /<marché>` | Redirige vers la langue par défaut du marché. `404` si rien n'est publié |
| `GET /<marché>/<langue>` | Sommaire de la boutique publiée |
| `GET /<marché>/<langue>/<adresse>` | Page publiée |
| `GET /<marché>/<langue>/blog/<adresse>` | Article publié |
| `GET /<marché>/<langue>/produits/<adresse>` | Produit référencé par le contenu publié ; nom, prix et stock lus au catalogue |
| `GET /health` | Identité du thème, ce qu'il sait rendre, compteurs du cache |
| `GET /theme/<empreinte>.css` | Feuille de style immuable |
| Toute autre adresse | `404` |

L'adresse complète `/apercu?grant=…` ne suffit donc pas : ouverte sans la session d'administration de son auteur (copie, historique, journal), elle aboutit à « Connexion requise » sans contenu. Le code de l'étape 3 ne sert à rien sans le nonce gardé par le navigateur qui a commencé l'échange.

Les réponses d'aperçu portent `Cache-Control: private, no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`, une CSP sans script et `X-Theme-Version`.

## Boutique publiée et cache

Le marché est le code du canal sans accents (`belgique`, `etats-unis`). À chaque requête, le serveur demande à l'API où en est le pointeur publié du marché (`publishedSite`) : une publication ou un retour arrière s'applique à la requête suivante. L'artefact désigné est lu une fois, son empreinte SHA-256 vérifiée, puis gardé tant que le pointeur le désigne. Il ne contient que des versions de contenu ; prix, stocks et noms de produits sont lus par la Shop API du canal.

Un rendu est gardé en mémoire sous une clé faite de toutes les dimensions de S02 (`src/cache.ts`) : boutique, marché, canal, langue, devise, publication, artefact, page, version de page, expérience, version d'expérience, variante, audience, révision du catalogue, et identité du thème. Hors expérience, les trois champs valent `none` ; l'audience vaut `public`. Quand le serveur voit une nouvelle publication pour un marché, il retire les rendus et l'artefact précédents de ce marché. Les aperçus privés ne passent jamais par ce cache.

Chaque réponse publique porte `X-Cache` (`HIT` ou `MISS`), `X-Publication`, `X-Artifact`, `X-Cache-Partition` (marché, langue, devise), `X-Cache-Key` (condensat de la clé) et `Cache-Control: no-cache`. Elle ne pose aucun cookie.

## Thème et identité de version

`src/theme/manifest.json` nomme le thème, sa version, les schémas de contenu qu'il sait rendre (`local-preview-1` écrit par S11, `site-article-1` pour les articles), les schémas de réglages (`site-theme-1`) et les préréglages d'accent et de typographie. L'identité `boutique@1.0.0+sha256:<16 hex>` est calculée au démarrage sur les fichiers listés dans le manifeste : toute modification du rendu change l'identité. Une version enregistrée pour un autre schéma n'est pas rendue (état « Thème incompatible »).

Navigation, réglages et médias arrivent de l'API dans leur dernière version, résolus dans la langue rendue. Un lien cassé ou non traduit n'est pas affiché et un avertissement le signale ; un article sans la langue demandée répond `422` sans texte d'une autre langue. Le pied de l'aperçu liste les versions rendues.

`src/checkout.ts` prépare les requêtes du parcours d'achat S20 pour la boutique publiée. L'aperçu ne les appelle pas : le bloc produit indique que l'achat est désactivé.

Le contenu ne contient ni prix ni stock. Une référence produit supprimée ou absente du canal est remplacée par un avertissement, sans prix ; un produit désactivé ou sans variante est signalé comme non vendable sur ce marché.

## Contrôles

```sh
cd apps/storefront
../../node_modules/.bin/tsc -p tsconfig.json
node --test test/*.test.ts
```

Les parcours contre l'API et PostgreSQL réels sont dans `infra/tests/s21/`.
