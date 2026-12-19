# Où le nom Vendure apparaît-il en dehors du Dashboard ?

Recherche du 19 décembre 2026 pour le ticket [#34](https://github.com/Lavic69/E-com-system-AI/issues/34) de la carte [#31](https://github.com/Lavic69/E-com-system-AI/issues/31). Elle reprend les endroits que la recherche sur la marque (`docs/recherche/marque-vendure-administration.md`, branche `research/marque-vendure-administration`) avait laissés hors de son périmètre. Le Dashboard n'est pas refait ici.

Cette recherche liste les endroits et le moyen de changer chacun. Elle ne décide pas quoi en faire.

## Réponse courte

**Hors du Dashboard, le moteur ne montre son nom sur aucune page ni dans aucun courriel. Le nom sort par quatre canaux techniques : des noms d'en-têtes HTTP, les lignes de journal, la documentation du schéma GraphQL, et des identifiants que notre propre code a nommés d'après Vendure.**

1. **Acheteur.** Rien à l'écran. Deux en-têtes de réponse, lisibles dans les outils du navigateur : `X-Cache-Partition: vendure-channel:<n> <langue> <devise>`, posé par notre site de vente sur chaque page publique, et probablement `Access-Control-Expose-Headers: vendure-auth-token` sur les images servies par le moteur (à confirmer par un essai).
2. **Marchand.** Sur son Mac, les lignes de journal du moteur portent `[Vendure Server]` et `[Vendure Worker]`, et les messages de démarrage nomment Vendure et sa version. Il ne les voit que si l'application les montre ou les écrit dans un fichier. Dans l'administration actuelle, trois textes écrits par nous disent « Vendure », et la page de mesure affiche `vendure-channel:<n>`.
3. **Agent.** C'est lui qui en voit le plus : les en-têtes `vendure-token`, `vendure-auth-token` et `vendure-api-key` s'il parle au moteur sans intermédiaire, trois descriptions du schéma, les chemins `node_modules/@vendure/…` dans les traces d'erreur hors production, et nos champs `vendurePaymentId`, `marketId` et `authoritativeSource`.
4. **Courriels.** Aucun courriel ne part aujourd'hui : le plugin de courriel de Vendure n'est ni installé ni chargé, et notre confirmation de commande passe par un transport local de simulation. Les gabarits par défaut de ce plugin ne contiennent pas le nom Vendure.
5. **Moyens.** Les en-têtes, le cookie, le contexte du journal, l'explorateur GraphQL et la télémétrie se règlent par des options prévues. Les identifiants à nous se changent dans notre code, avec un effet sur le contrat et les données. Trois endroits n'ont aucun réglage : les descriptions du schéma, le texte des messages du moteur et le marqueur `__vendure_secret_unchanged_v1__`. Ils se traitent dans la ligne de commande ou par une modification du paquet.

## Méthode et niveaux de preuve

- Code du projet lu sur `main` (`f9de0f9`) : `apps/commerce`, `apps/storefront`, `packages/contracts`, `infra/dev`, et `apps/dashboard/src/extensions` pour nos seuls textes.
- Paquets installés lus dans `node_modules` : `@vendure/core` 3.8.0, `@vendure/common` 3.8.0, `@vendure/asset-server-plugin` 3.8.0, le plugin serveur de `@vendure/dashboard` 3.8.0, `@nestjs/apollo`, `@apollo/server`, `cors`. Ce sont les seuls paquets Vendure installés.
- Recherche de toutes les chaînes contenant « vendure » dans le code exécuté de `@vendure/core`, `@vendure/common` et `@vendure/asset-server-plugin`, hors commentaires, imports et dossier `testing`, puis dans les 81 fichiers `.graphql` du schéma et les 28 fichiers de messages.
- Dépôt amont `vendurehq/vendure` au tag `v3.8.0` pour ce qui n'est pas installé (`@vendure/email-plugin`, `@vendure/graphiql-plugin`, gabarit de `@vendure/create`) et pour la documentation.
- Tout est en lecture seule. Ni le moteur ni le site de vente n'ont été lancés : aucune réponse HTTP, aucun journal et aucun schéma servi n'ont été observés.

| Marque | Sens |
|---|---|
| **[code]** | Lu dans le code du projet ou d'un paquet installé |
| **[doc]** | Documentation de Vendure 3.8, dans le dépôt amont au tag `v3.8.0` |
| **[amont]** | Code du dépôt `vendurehq/vendure` au tag `v3.8.0`, pour un paquet non installé |
| **[à essayer]** | Déduit de la lecture, à confirmer sur un moteur lancé avant de s'y fier |

Les chemins `dist/…` sont ceux de `@vendure/core` dans `node_modules`. Les numéros de ligne du projet valent pour `main` au 19 décembre 2026.

## Tableau récapitulatif

### Ce qui se voit

« Prévu » veut dire : une option documentée de Vendure suffit. « Code à nous » : le changement se fait dans ce dépôt, sans toucher aux paquets.

| Endroit | Qui le voit | Valeur par défaut | Valeur actuelle chez nous | Moyen de le changer | Prévu par Vendure |
|---|---|---|---|---|---|
| En-tête de réponse `X-Cache-Partition` du site de vente | Acheteur (outils du navigateur), robots, développeur | Sans objet : en-tête à nous | `vendure-channel:<n> <langue> <devise>` sur chaque page publique | Code à nous : retirer l'en-tête ou changer la forme de `marketId` | Sans objet |
| En-tête `Access-Control-Expose-Headers` des réponses du moteur, images comprises | Acheteur (outils du navigateur) **[à essayer]**, agent, développeur | `vendure-auth-token`, dès que la méthode `bearer` est active | Actif : `tokenMethod: ['bearer', 'cookie']` | `authOptions.authTokenHeaderKey` | Oui |
| En-tête de session `vendure-auth-token` | Agent, développeur | `vendure-auth-token` | Défaut | `authOptions.authTokenHeaderKey`, puis nos appelants | Oui |
| En-tête de marché `vendure-token` (ou paramètre d'adresse du même nom) | Agent, développeur | `vendure-token` | Défaut | `apiOptions.channelTokenKey`, puis nos appelants | Oui |
| En-tête de clé d'API `vendure-api-key` | Agent, développeur | `vendure-api-key` | Inactif : la méthode `api-key` n'est pas activée | `authOptions.apiKeyHeaderKey` | Oui |
| Cookie de session du moteur | Marchand, développeur | `session` | `session-<identifiant de session locale>` | `authOptions.cookieOptions.name` | Oui. Pas de nom Vendure, ni par défaut ni chez nous |
| Contexte des lignes de journal | Marchand si l'application montre ou enregistre le journal, développeur | `[Vendure Server]`, `[Vendure Worker]` | Défaut, niveau `Warn` | `logger` : un journal à nous qui implémente `VendureLogger` | Oui |
| Messages de démarrage du moteur | Idem | « Bootstrapping Vendure Server (pid: …) », « Vendure server (v3.8.0) now running on port … », « Vendure Worker is ready » | Masqués par le niveau `Warn` | Garder un niveau qui les masque, ou les réécrire dans un journal à nous | Le niveau oui ; la réécriture du texte non |
| Erreurs de démarrage du moteur | Idem | « [Vendure] Refusing to start: … », « Plugin "…" is not compatible with this version of Vendure. » | Remplacées par un message à nous dans `server.ts` et `worker.ts` ; la ligne de journal d'incompatibilité reste | Code à nous | Non |
| Descriptions du schéma GraphQL | Agent, développeur | Trois descriptions nomment Vendure ; introspection ouverte | Défaut | `apiOptions.introspection: false` coupe toute la documentation ; pour ces trois textes, code à nous dans la ligne de commande, ou modification du paquet | Fermer oui ; réécrire non |
| Traces d'erreur de l'API | Agent, développeur | Chemins `node_modules/@vendure/core/…` dans `extensions.stacktrace` hors production **[à essayer]** | Actif : le lanceur local pose `NODE_ENV=development` | `NODE_ENV=production`, ou un plugin Apollo par `apiOptions.apolloServerPlugins` | Règle d'Apollo Server, pas un réglage de Vendure |
| Marqueur de secret masqué | Agent, développeur | `__vendure_secret_unchanged_v1__` à la place d'une valeur secrète | Jamais émis : aucun champ de type `secret` | Constante de `@vendure/common` : filtrer dans la ligne de commande ou modifier le paquet | Non |
| Explorateur GraphQL | Développeur | Désactivé | Désactivé | `apiOptions.adminApiPlayground`, `shopApiPlayground` | Oui |
| Page de repli sur `/dashboard` | Marchand, développeur | Titre « Vendure Dashboard », lien vers docs.vendure.io | Servie quand l'administration n'est pas construite | Retirer `DashboardPlugin` de la configuration | Oui : elle part avec le Dashboard |
| Courriels | Acheteur, membre | Sans plugin de courriel : aucun envoi | Aucun envoi réel | Voir section 1 | Oui |
| Champ `vendurePaymentId` de notre API | Agent, développeur | Sans objet : champ à nous | Type `CheckoutPaymentAttempt`, événements, contrat, colonne | Code à nous, avec migration et nouvelle version du contrat | Sans objet |
| Valeurs `vendure-channel:<n>` et `vendure:order,payment` de notre API | Marchand (page de mesure actuelle), agent | Sans objet : valeurs à nous | `marketId` partout, `authoritativeSource` au rapprochement | Code à nous, avec effet sur les données déjà écrites | Sans objet |
| Textes à nous qui nomment Vendure | Marchand, agent | Sans objet | Trois textes de la page de mesure, les définitions de mesure | Code à nous | Sans objet |
| Requêtes vers `telemetry.vendure.io` | Marchand (pare-feu ou outil réseau du Mac) | Activées | Désactivées | `VENDURE_DISABLE_TELEMETRY=true` | Oui |

### Ce qui reste interne

Personne ne le voit sans ouvrir le code, le paquet de l'application ou la base.

| Endroit | Valeur | Remarque |
|---|---|---|
| Noms de paquets et de dossiers | `node_modules/@vendure/core`, `@vendure/common`, `@vendure/asset-server-plugin` | Présents dans toute application qui embarque le moteur. Visibles si l'on ouvre le paquet de l'application |
| Nos fichiers | `apps/commerce/src/vendure-config.ts`, `dist/vendure-config.js` | Renommage libre |
| Variables d'environnement | `VENDURE_DISABLE_TELEMETRY`, `VENDURE_ENCRYPTION_KEY`, `VENDURE_ENABLE_INSTRUMENTATION`, `VENDURE_RUNNING_IN_CLI` | Lues par le moteur ; pas de réglage pour les renommer |
| Tables et colonnes du moteur | Aucune ne porte le nom | 91 créations de table dans la migration initiale, aucune occurrence |
| Notre colonne | `checkout_payment_attempt."vendurePaymentId"` | Liée au champ d'API du même nom |
| Clés du magasin de réglages | `vendure.encryption.keyCheck`, `vendure.dashboard…` | La première n'existe qu'avec une clé de chiffrement ; la seconde vient de `DashboardPlugin` |
| Préfixe du cache de sessions | `vendure-session-cache` | Option `cachePrefix` de `DefaultSessionCacheStrategy` |
| Base temporaire de migration | `vendure_shadow_<suffixe>` | Créée puis supprimée par `generateMigration` ; poste du développeur seulement |
| Dossier de télémétrie | `.vendure/.installation-id` | Seulement si la télémétrie est active ; absent du projet |
| Noms de classes et de types | `VendureConfig`, `VendurePlugin`, `VendureEntity` | Code source |

## 1. Courriels envoyés aux acheteurs et aux membres

### Ce que fait le projet aujourd'hui

- **[code]** `@vendure/email-plugin` n'est ni dans `apps/commerce/package.json` ni dans `node_modules/@vendure/`, et `apps/commerce/src/plugins/index.ts` ne le charge pas. Le moteur seul n'envoie aucun courriel : il publie des événements que personne n'écoute.
- **[code]** La confirmation de commande est à nous : `apps/commerce/src/plugins/checkout/payment.service.ts` (ligne 372) prépare un message `template: 'order-confirmation'` et le remet à `LocalMailTransport` (`apps/commerce/src/plugins/operations/local-mail.ts`). Ce transport n'accepte que `127.0.0.1` et l'environnement `simulation`. Il n'y a ni adresse d'expéditeur, ni gabarit, ni pied de page dans le dépôt.
- **[code]** Aucun autre envoi n'a été trouvé dans `apps/commerce` : rien pour les membres, ni invitation ni réinitialisation de mot de passe. `@vendure/core` ne dépend d'aucune bibliothèque d'envoi de courriel.

Conséquence : l'expéditeur, les gabarits et le pied de page sont à écrire. Aucun n'hérite d'un texte de Vendure.

### Si le plugin de courriel de Vendure est ajouté plus tard

- **[amont]** Les sept fichiers de `packages/email-plugin/templates` ne contiennent pas le mot Vendure. L'en-tête partagé affiche `[company header]` et le pied `[footer text]` : ce sont des textes à remplacer, en anglais comme le reste des gabarits.
- **[amont]** L'expéditeur est `{{ fromAddress }}`, sans valeur par défaut dans le plugin. Il vient de `globalTemplateVars.fromAddress`. Le gabarit de `@vendure/create` met `"example" <noreply@example.com>`.
- **[amont]** Les objets sont en anglais et sans nom de marque : « Order confirmation for #… », « Please verify your email address », « Forgotten password reset », « Please verify your change of email address ».
- **[amont]** Seule la boîte de développement porte le nom : `dev-mailbox.html` a pour titre « Vendure Development Inbox » et pour en-tête « Vendure Dev Mailbox ». Elle n'est servie qu'avec `devMode: true`, sur la route choisie.
- **[amont] [doc]** Les moyens sont prévus : `templateLoader` ou `templatePath` pour des gabarits à nous, `globalTemplateVars` pour l'expéditeur ([options du plugin](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/core-plugins/email-plugin/email-plugin-options.mdx)), `.setSubject()` et `.setFrom()` sur chaque gestionnaire (`packages/email-plugin/src/handler/event-handler.ts`).

## 2. API du moteur

### Noms d'en-têtes

- **[code]** Trois noms par défaut portent « vendure » : `vendure-auth-token`, `vendure-api-key` et `vendure-token` (`@vendure/common/lib/shared-constants.js`, lignes 20 à 23, repris par `dist/config/default-config.js`).
- **[code]** Notre configuration ne change aucun des trois (`apps/commerce/src/foundation-config.ts`). Elle active `tokenMethod: ['bearer', 'cookie']`.
- **[code]** `vendure-auth-token` est un en-tête de réponse : le moteur l'écrit quand une session s'ouvre par jeton (`dist/api/common/set-session-token.js`, ligne 26). Notre site de vente le lit côté serveur (`apps/storefront/src/api.ts`, ligne 25).
- **[code]** `vendure-token` est un en-tête de requête, ou un paramètre d'adresse du même nom, qui désigne le canal du marché (`dist/service/helpers/request-context/request-context.service.js`, lignes 138 à 147). Notre site de vente l'envoie côté serveur (`apps/storefront/src/api.ts`, lignes 35, 88 et 95).
- **[code]** `vendure-api-key` ne sert qu'avec la méthode `api-key`, absente de notre configuration. C'est la méthode qu'une ligne de commande utiliserait le plus naturellement : la question se posera au moment de la choisir.
- **[code]** Quand la méthode `bearer` est active, le moteur ajoute le nom de l'en-tête de session aux en-têtes exposés par CORS (`dist/bootstrap.js`, fonction `setExposedHeaders`). La bibliothèque `cors` écrit alors `Access-Control-Expose-Headers` sur chaque réponse qui n'est pas une pré-requête, sans regarder l'origine (`node_modules/cors/lib/index.js`, lignes 182 à 188). **[doc]** La page AuthOptions le dit aussi : la méthode `bearer` ajoute `Access-Control-Expose-Headers: vendure-auth-token`.
- **[à essayer]** Les images du site de vente sont chargées par le navigateur de l'acheteur à l'adresse du serveur de médias du moteur. Si ces réponses passent par le même traitement CORS, l'acheteur reçoit `Access-Control-Expose-Headers: vendure-auth-token` avec chaque image. Une requête sur une image du moteur lancé tranche.
- **[doc]** Les trois noms se changent par `authOptions.authTokenHeaderKey`, `authOptions.apiKeyHeaderKey` ([AuthOptions](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/typescript-api/auth/auth-options.mdx)) et `apiOptions.channelTokenKey` ([ApiOptions](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/typescript-api/configuration/api-options.mdx)).
- **[code]** Changer un nom oblige à changer nos appelants : `apps/storefront/src/api.ts`, le faux serveur de `apps/storefront/test/published.test.ts` et les bancs `infra/tests/s10`, `s11`, `s12` et `s20`.

### Cookies

- **[code]** Le cookie de session s'appelle `session` par défaut (`DEFAULT_COOKIE_NAME`) et `session-<identifiant de session locale>` chez nous (`foundation-config.ts`, ligne 28). Aucun des deux ne nomme Vendure.
- **[doc]** Le nom se règle par `authOptions.cookieOptions.name`, qui accepte aussi deux noms distincts pour les deux API ([CookieOptions](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/typescript-api/auth/cookie-options.mdx)).

### Messages d'erreur

- **[code]** Les messages traduits du moteur ne nomment pas Vendure, ni en anglais ni en français (`dist/i18n/messages/en.json`, `fr.json`). Sur 28 langues, une seule occurrence : la clé `no-valid-channel-specified` du fichier espagnol cite l'en-tête `vendure-token`, et aucun code ne référence cette clé.
- **[code]** Les codes d'erreur ne portent pas le nom.
- **[code]** Hors production, Apollo Server joint la trace d'exécution aux erreurs : `includeStacktraceInErrorResponses` vaut vrai tant que `NODE_ENV` n'est ni `production` ni `test` (`node_modules/@apollo/server/dist/cjs/ApolloServer.js`, lignes 138 et 139). Vendure 3.8 ne règle pas ce point : `adminApiDebug` et `shopApiDebug` existent encore dans la configuration mais ne sont plus lus par l'API. Notre lanceur pose `NODE_ENV=development` (`infra/dev/session.mjs`, ligne 94).
- **[à essayer]** Une erreur non prévue renverrait donc une trace dont les lignes contiennent `node_modules/@vendure/core/dist/…`. À vérifier sur une erreur provoquée.
- **[code]** Quatre textes du moteur nomment Vendure sans passer par l'API : ils partent au démarrage. « [Vendure] Refusing to start: … » (mot de passe par défaut du super-administrateur avec `NODE_ENV=production`), « [Vendure] The configured encryption key does not match… », « [Vendure] A `secret` custom field or config arg is configured… » et « Plugin "…" is not compatible with this version of Vendure. ». Voir section 4.

### Pages servies par le moteur

- **[code]** Explorateur GraphQL : désactivé par défaut (`adminApiPlayground: false`, `shopApiPlayground: false`) et chez nous. Dans cet état, `@nestjs/apollo` installe `ApolloServerPluginLandingPageDisabled` : aucune page n'est servie sur `/admin-api` ni `/shop-api`.
- **[code]** Ces deux options sont marquées dépréciées au profit de `@vendure/graphiql-plugin` (`dist/config/vendure-config.d.ts`). **[amont]** Ce plugin, non installé, titre sa page « Vendure GraphiQL - … » (`packages/graphiql-plugin/src/ui/App.tsx`, ligne 44).
- **[code]** Page de repli : `DashboardPlugin` sert `default-page.html` sur `/dashboard` quand l'administration n'est pas construite. Titre « Vendure Dashboard », lien vers docs.vendure.io. Le plugin est chargé (`apps/commerce/src/plugins/index.ts`, ligne 18). Cette page disparaît avec lui.
- **[code]** Point de santé `/health` : aucune chaîne « vendure » dans `dist/health-check`.
- **[à essayer]** Rien dans `@vendure/core` ne désactive l'en-tête `X-Powered-By` d'Express. S'il sort, il ne nomme pas Vendure, mais il nomme une brique.

### Adresses des médias

- **[code]** Forme actuelle : `http://127.0.0.1:<port>/assets/…`, par `route: 'assets'` et `assetUrlPrefix` (`apps/commerce/src/plugins/index.ts`, lignes 13 à 17). Le nom n'y figure pas.
- **[code]** `@vendure/asset-server-plugin` ne contient aucune chaîne « vendure » dans son code exécuté. Ses en-têtes de réponse sont `Cache-Control`, `Content-Type`, `X-Content-Type-Options`, `Content-Security-Policy` et, pour certains fichiers, `Content-Disposition`.
- **[doc]** `route` et `assetUrlPrefix` sont les réglages prévus ([options du serveur de médias](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/core-plugins/asset-server-plugin/asset-server-options.mdx)).

## 3. Site de vente

Le site de vente est entièrement à nous (`apps/storefront`). Le navigateur ne reçoit aucun script et ne parle jamais à l'API du moteur : c'est le serveur du site qui l'appelle. Seules les images viennent du moteur.

- **[code]** Balises : `charset`, `viewport`, `robots` sur les aperçus et le parcours d'achat, `theme-version` et `title` (`src/published.ts`, lignes 148 à 151 ; `src/purchase.ts`, lignes 153 à 156 ; `src/preview.ts`, lignes 13 à 17). Aucune balise `generator`.
- **[code]** Pied de page : il vient du contenu de la boutique (`src/theme/render.ts`, ligne 80). Aucun « propulsé par ».
- **[code]** Cookies : `sfo_<marché>` (session d'achat), `sfc_<marché>`, `sfm` (mesure), `sfp_<id>` et `sfp_n_<id>` (aperçu privé). La valeur de `sfo_` est le jeton de session du moteur, opaque.
- **[code]** Erreurs : l'acheteur lit nos libellés, choisis par code d'erreur, avec un libellé général à défaut (`src/purchase.ts`, ligne 169). Le message du moteur n'est jamais affiché. Le code figure dans l'attribut `data-error`.
- **[code]** Un seul endroit nomme Vendure : l'en-tête `X-Cache-Partition`, posé sur chaque réponse publique avec la valeur `<marketId> <langue> <devise>` (`src/server.ts`, lignes 186 et 187). Or `marketId` vaut `vendure-channel:<n>` (`apps/commerce/src/g1-config.ts`, ligne 34). Les bancs le vérifient sous cette forme (`apps/storefront/test/published.test.ts`, ligne 141 ; `infra/tests/g2/verify.mjs`, ligne 398).
- Moyen : code à nous. Retirer l'en-tête ou y mettre la clé du marché règle le site. Changer la forme de `marketId` règle aussi la section 5, mais touche des données déjà écrites.

## 4. Sur le Mac du marchand, avec le moteur en local

Aucune application de bureau n'existe encore. Ce qui suit décrit le lanceur de développement actuel (`infra/dev`) et ce que le moteur ferait dans n'importe quelle coque.

### Processus, dossiers, fichiers

- **[code]** Processus : `node` avec pour argument `apps/commerce/dist/server.js` ou `worker.js` (`infra/dev/processes.mjs`, lignes 28 à 33). Rien dans `@vendure/core` ne règle `process.title`. Le nom affiché par le Moniteur d'activité sera celui que la coque donnera au processus.
- **[code]** Dossiers de données : `.data/<session>/` avec `postgres`, `media`, `backups` et `session.json` (`infra/dev/session.mjs`). Le nom n'y figure pas.
- **[code]** Fichiers de journal : aucun. La sortie des processus est renvoyée au terminal. Le moteur n'écrit pas de fichier de journal de lui-même.
- **[code]** `.vendure/.installation-id` : écrit à la racine du projet par la télémétrie, en secours de la base (`dist/telemetry/collectors/installation-id.collector.js`). La télémétrie étant coupée, il n'existe pas.
- Les dossiers `node_modules/@vendure/…` seront dans le paquet de l'application. Voir « Ce qui reste interne ».

### Journal et messages au démarrage

- **[code]** Le journal par défaut préfixe chaque ligne sans contexte par `[Vendure Server]`, ou `[Vendure Worker]` dans le worker (`dist/config/logger/default-logger.js`, ligne 9 ; `dist/bootstrap.js`, ligne 166).
- **[code]** Messages de niveau `info` qui nomment Vendure : « Bootstrapping Vendure Server (pid: …)... », « Vendure server (v3.8.0) now running on port … » dans un cadre qui liste « Shop API », « Admin API », « Asset server » et « Dashboard UI », « Bootstrapping Vendure Worker (pid: …)... », « Vendure Worker is ready », et, si la télémétrie est active, « Anonymous telemetry is enabled to help us improve Vendure. ».
- **[code]** Chez nous, `logger: new DefaultLogger({ level: LogLevel.Warn })` masque ces messages. Le préfixe `[Vendure Server]` reste sur les avertissements et les erreurs émis sans contexte. Les messages que nous écrivons nous-mêmes sont en français et sans le nom : « API locale prête sur 127.0.0.1:… », « Worker local prêt. ».
- **[code]** `server.ts` et `worker.ts` attrapent l'erreur de démarrage et affichent « Échec du démarrage API… » ou « Échec du démarrage worker. ». Les textes « [Vendure] … » ne sortent donc pas par là. Une incompatibilité de plugin est en revanche journalisée en erreur avant d'être levée (`dist/bootstrap.js`, lignes 236 à 246) ; nos huit plugins déclarent `compatibility: '3.8.0'`, ce qui la rend possible à la prochaine montée de version.
- **[doc]** Le moyen prévu est l'option `logger` : un objet qui implémente `VendureLogger` reçoit chaque message et son contexte et en fait ce qu'il veut ([guide Logging](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/developer-guide/logging/index.mdx), [VendureLogger](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/typescript-api/logger/vendure-logger.mdx)). **[code]** `setDefaultContext` y est facultatif : sans lui, le worker ne pousse pas « Vendure Worker ».
- Le contexte se remplace donc par un moyen prévu. Le texte des messages ne se règle pas : un journal à nous peut le filtrer ou le réécrire, ce qui est du code à nous à maintenir.

### Télémétrie

- **[code]** Active par défaut : le serveur envoie un relevé à `https://telemetry.vendure.io/api/v1/collect` au démarrage, puis environ une fois par jour (`dist/telemetry/telemetry.service.js`). Sur un Mac, un pare-feu applicatif afficherait ce nom d'hôte.
- **[code]** Chez nous, elle est coupée à deux endroits : `process.env.VENDURE_DISABLE_TELEMETRY = 'true'` dans `foundation-config.ts` (ligne 8) et dans l'environnement des processus (`infra/dev/session.mjs`).
- **[doc]** C'est le moyen prévu ([guide Telemetry](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/developer-guide/telemetry/index.mdx)). Une application de bureau devra poser cette variable elle-même.

## 5. Ce qu'un agent verrait par une ligne de commande

Aucune ligne de commande n'existe encore. Ce qu'un agent verra dépend d'elle : si elle relaie telles quelles les requêtes et les réponses du moteur, il voit tout ce qui suit ; si elle a ses propres commandes et ses propres sorties, il ne voit que ce qu'elle laisse passer.

### Venant du moteur

- **[code]** Noms de types et de champs : aucun ne contient « vendure » dans les 81 fichiers `.graphql` du schéma (`dist/api/schema`).
- **[code]** Descriptions : trois nomment Vendure. `CreateAddressInput` et `UpdateAddressInput` disent « … a Country that has been defined in the Vendure server » (`dist/api/schema/common/common-types.graphql`, lignes 208 et 229). L'énumération `Permission` dit « … used in some Vendure resolvers… » (`dist/api/config/generate-permissions.js`, ligne 15).
- **[code]** L'introspection est ouverte par défaut et chez nous. **[doc]** `apiOptions.introspection: false` la ferme, avec la mise en garde que les outils qui en dépendent cessent de fonctionner. Il n'y a pas de réglage pour réécrire une description.
- **[code]** En-têtes et traces d'erreur : section 2.
- **[code]** `__vendure_secret_unchanged_v1__` : l'API d'administration renvoie ce marqueur à la place d'une valeur de type `secret` que le membre n'a pas le droit de lire, et l'accepte en retour pour dire « ne change rien » (`@vendure/common/lib/shared-constants.js`, lignes 31 et 37). Notre configuration ne déclare aucun champ `secret` : il n'est pas émis aujourd'hui. C'est une constante, sans réglage.
- **[code]** La version du moteur n'est exposée par aucun champ de l'API : `VENDURE_VERSION` ne sert qu'au journal, au contrôle de compatibilité des plugins et à la télémétrie.
- **[à essayer]** Le schéma servi n'a pas été lu sur un moteur lancé. Les descriptions ajoutées par les plugins chargés ont été cherchées dans leur code, pas dans une introspection.

### Venant de notre code

- **[code]** `vendurePaymentId` : champ du type `CheckoutPaymentAttempt` de l'API d'administration (`apps/commerce/src/plugins/checkout/checkout.plugin.ts`, ligne 111), présent aussi dans les événements du checkout (`events.ts`), dans le contrat (`packages/contracts/contracts.schema.json`) et en colonne (`payment-attempt.entity.ts`, ligne 44).
- **[code]** `marketId: "vendure-channel:<n>"` : construit dans `g1-config.ts` (ligne 34), `checkout/quote.ts` (ligne 43), `checkout/events.ts` (ligne 82) et `checkout/payment.service.ts` (ligne 406). Il sort dans les devis, les événements, le site publié, la mesure et le journal des opérations.
- **[code]** `authoritativeSource: "vendure:order,payment"` : réponse du rapprochement de la mesure (`measurement/measurement.service.ts`, ligne 544).
- **[code]** Définitions de mesure servies par `measurementMetrics` : « Canal Vendure résolu par le serveur… », « … de la commande Vendure », « Commandes Vendure dont orderPlacedAt… », « paiement Vendure à l'état Settled » (`measurement/metrics.ts`, lignes 24, 27, 110, 111, 142 et 158).
- **[code]** Exemples du contrat : `"roundingPolicy": "vendure-default-money-3.8.0"` (`packages/contracts/examples.json`). Aucun code ne produit cette valeur aujourd'hui.
- **[code]** Dans l'administration actuelle, à l'écran du marchand : « … confirmés par Vendure », « … commandes confirmées par Vendure », « … de vraies commandes Vendure locales » (`apps/dashboard/src/extensions/measurement/index.tsx`, lignes 206 et 256 ; `parts.tsx`, ligne 151) et « Marché `vendure-channel:<n>` » (`index.tsx`, ligne 92). Ces pages seront refaites ; les textes et la valeur viennent de nous.
- Moyen : code à nous. Les textes se changent sans effet de bord. `vendurePaymentId` demande une migration et une nouvelle version du contrat. `marketId` est écrit dans des événements, des faits de mesure et des dossiers d'action déjà enregistrés : changer sa forme pose la question de ces données.

## Mentions de licence : signalées, non traitées

Trois endroits portent des mentions qu'une licence peut imposer de garder. Ils relèvent de la recherche de licence, pas de celle-ci.

- Les champs `license`, `repository` et `homepage` des `package.json` de `@vendure/core`, `@vendure/common` et `@vendure/asset-server-plugin` (`GPL-3.0-or-later`).
- Les fichiers `README.md` de ces paquets, embarqués avec eux.
- `apps/commerce/src/plugins/operations/generated/LICENSES.txt`, déjà présent dans le dépôt.

Renommer un en-tête, un cookie ou un contexte de journal par une option de configuration ne modifie aucun fichier de ces paquets. Modifier un paquet (descriptions du schéma, textes de messages, constante du marqueur de secret) crée une version modifiée, avec les obligations que la recherche de licence précisera.

## Ce qui n'a pas été établi

- **Rien n'a été lancé.** Aucune réponse HTTP, aucun journal, aucun schéma servi n'a été observé. Les points marqués [à essayer] restent des déductions.
- **Si les images servies à l'acheteur portent `Access-Control-Expose-Headers: vendure-auth-token`.** C'est le seul endroit où le nom pourrait atteindre un acheteur depuis le moteur.
- **Le contenu exact des traces d'erreur** hors production, et ce qu'en garde l'API en `NODE_ENV=production`.
- **La page GraphiQL de `@nestjs/apollo`**, servie si l'on active l'explorateur : son contenu n'a pas été lu.
- **L'effet d'un changement de nom d'en-tête sur le Dashboard** tant qu'il sert encore d'administration.
- **Les versions 3.8.1 et suivantes**, ni `master` : seule la 3.8.0 installée a été lue, et le tag `v3.8.0` pour l'amont.
- **Les plugins de Vendure non installés** autres que le courriel et GraphiQL (file de tâches, durcissement, paiement) : non lus.
- **Les dépendances du moteur** (NestJS, TypeORM, Apollo) : cherchées seulement là où elles décident d'un point cité.
- **Le vocabulaire du moteur qui n'est pas son nom** (`Channel`, `Administrator`, `superadmin`, `__default_channel__`) : hors du ticket. Un agent le verra dans le schéma ; il ne correspond pas au vocabulaire de `docs/produit/GLOSSARY.md`.
- **Le droit des marques et les obligations de licence** : hors périmètre.
- **Ce que la coque de bureau affichera** (nom de processus, journal, dossier de données) : elle n'est pas choisie.

## Sources

Code du projet, sur `main` (`f9de0f9`)

- `apps/commerce/src/foundation-config.ts`, `g1-config.ts`, `vendure-config.ts`, `server.ts`, `worker.ts`, `plugins/index.ts`
- `apps/commerce/src/plugins/checkout/checkout.plugin.ts`, `events.ts`, `quote.ts`, `payment.service.ts`, `payment-attempt.entity.ts`
- `apps/commerce/src/plugins/measurement/metrics.ts`, `measurement.service.ts`, `measurement.plugin.ts`
- `apps/commerce/src/plugins/operations/local-mail.ts`
- `apps/commerce/src/migrations/1792513149156-InitialSchema.ts`
- `apps/storefront/src/server.ts`, `api.ts`, `purchase.ts`, `published.ts`, `preview.ts`, `theme/render.ts`, `README.md`
- `apps/dashboard/src/extensions/measurement/index.tsx`, `parts.tsx`
- `packages/contracts/contracts.schema.json`, `examples.json`
- `infra/dev/processes.mjs`, `session.mjs`, `run.mjs`

Paquets installés (`node_modules`)

- `@vendure/common` 3.8.0 : `lib/shared-constants.js`
- `@vendure/core` 3.8.0 : `dist/config/default-config.js`, `dist/config/vendure-config.d.ts`, `dist/bootstrap.js`, `dist/config/logger/default-logger.js`, `dist/api/config/configure-graphql-module.js`, `dist/api/config/generate-permissions.js`, `dist/api/schema/common/common-types.graphql`, `dist/api/common/set-session-token.js`, `dist/service/helpers/request-context/request-context.service.js`, `dist/i18n/messages/*.json`, `dist/telemetry/`, `dist/migrate.js`, `dist/service/helpers/encryption-key-verifier/encryption-key-verifier.service.js`, `dist/service/helpers/utils/check-superadmin-credentials.js`, `dist/config/session-cache/default-session-cache-strategy.js`
- `@vendure/asset-server-plugin` 3.8.0 : `lib/src/plugin.js`, `lib/src/asset-server.js`
- `@vendure/dashboard` 3.8.0, plugin serveur seulement : `dist/plugin/dashboard.plugin.js`, `dist/plugin/default-page.html`
- `@nestjs/apollo` : `dist/drivers/apollo-base.driver.js` ; `@apollo/server` : `dist/cjs/ApolloServer.js` ; `cors` : `lib/index.js`

Dépôt amont `vendurehq/vendure`, tag `v3.8.0`, lu le 19 décembre 2026

- Gabarits de courriel : <https://github.com/vendurehq/vendure/tree/v3.8.0/packages/email-plugin/templates>
- Gestionnaires de courriel par défaut : <https://github.com/vendurehq/vendure/blob/v3.8.0/packages/email-plugin/src/handler/default-email-handlers.ts>
- Boîte de développement : <https://github.com/vendurehq/vendure/blob/v3.8.0/packages/email-plugin/dev-mailbox.html>
- Gabarit de configuration de `@vendure/create` : <https://github.com/vendurehq/vendure/blob/v3.8.0/packages/create/templates/vendure-config.hbs>
- Page du plugin GraphiQL : <https://github.com/vendurehq/vendure/blob/v3.8.0/packages/graphiql-plugin/src/ui/App.tsx>
- Constantes partagées : <https://github.com/vendurehq/vendure/blob/v3.8.0/packages/common/src/shared-constants.ts>
- Démarrage et messages : <https://github.com/vendurehq/vendure/blob/v3.8.0/packages/core/src/bootstrap.ts>

Documentation de Vendure 3.8, même tag

- AuthOptions : <https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/typescript-api/auth/auth-options.mdx>
- CookieOptions : <https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/typescript-api/auth/cookie-options.mdx>
- ApiOptions : <https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/typescript-api/configuration/api-options.mdx>
- Guide Logging : <https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/developer-guide/logging/index.mdx>
- VendureLogger : <https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/typescript-api/logger/vendure-logger.mdx>
- Guide Telemetry : <https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/developer-guide/telemetry/index.mdx>
- Guide Channels (en-tête `vendure-token`) : <https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/core-concepts/channels/index.mdx>
- Options du plugin de courriel : <https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/core-plugins/email-plugin/email-plugin-options.mdx>
- Options du serveur de médias : <https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/core-plugins/asset-server-plugin/asset-server-options.mdx>
