# Ce qu'il faut refaire pour quitter le Dashboard de Vendure 3.8

Recherche du 19 décembre 2026 pour le ticket [#33](https://github.com/Lavic69/E-com-system-AI/issues/33) de la carte [#31](https://github.com/Lavic69/E-com-system-AI/issues/31).

Elle mesure ce que l'abandon de `@vendure/dashboard` oblige à réécrire. Elle ne choisit ni les écrans de la première version ni une architecture.

## Réponse courte

**Le moteur ne bouge pas, toute l'interface native est à réécrire.** Les pages du Dashboard ne font qu'appeler l'API d'administration publique du moteur. Cette API reste. En revanche aucun écran natif ne se récupère : leur code vit dans le paquet qu'on abandonne.

1. **59 pages natives** : 56 après connexion, 3 avant (connexion, mot de passe oublié, nouveau mot de passe). Par famille : Commandes 5, Produits et variantes 13, Stocks 2, Clients 4, Promotions 2, Médias 2, Réglages 15, Membres et rôles 5, Technique 7, page d'accueil 1.
2. **Ce qui est gros.** La fiche de commande (paiement, expédition, remboursement, changement d'état) et la modification d'une commande. La fiche produit avec ses variantes. Et quatre mécanismes que presque toutes les pages partagent : les listes (recherche, filtres, tri, actions en masse), les formulaires de fiche avec leurs traductions, les formulaires des règles paramétrables (promotions, livraison, paiement, collections) et la bibliothèque de médias.
3. **Pas d'écran de stock.** Le Dashboard n'en a pas : la quantité se règle variante par variante, sur la fiche de la variante.
4. **Une seule dépendance côté serveur.** Les chiffres de la page d'accueil native viennent d'une requête ajoutée par le plugin serveur du Dashboard. Tout le reste est dans l'API du moteur, documentée.
5. **Nos sept extensions tiennent au Dashboard par peu de choses** : l'enveloppe de page, les boutons et champs, le client d'API, le marché actif, les permissions, l'enregistrement des routes et du menu. Un quart du code n'importe rien du Dashboard et se reprend tel quel, dont les vues Paiements et Actions et les règles d'affichage de la mesure. Six extensions sont petites à porter, la publication est moyenne par son volume (15 routes).
6. **Les tests.** Les recettes de `npm run test:all` parlent à l'API : elles restent valables. Les neuf recettes navigateur entrent par le formulaire de connexion du Dashboard et, pour cinq d'entre elles, par son sélecteur de marché : l'entrée est à refaire, les vérifications sur nos écrans tiennent si leur balisage est conservé.
7. **Services à remplacer** : client d'API, connexion et session, permissions, marché actif, langue et formats, champs personnalisés, envoi de médias, réglages du membre, coque (menu, fil d'Ariane, notifications), et la chaîne de construction qui découvre nos extensions.
8. **Le parcours G2 ne traverse à l'écran aucune page native**, hors la connexion et la coque. La recette ouvre Ventes, Tunnel, Paiements et Publication, qui sont à nous. Le produit, la page et les réglages de marché y ont été posés par l'API. Les pages natives n'apparaissent que par deux liens (« Ouvrir le produit », « Ouvrir la commande ») et par les réglages qu'un marchand devrait faire à la main.

## Méthode et niveaux de preuve

- Paquets lus, en lecture seule : `@vendure/dashboard` 3.8.0, `@vendure/core` 3.8.0 (schéma de l'API d'administration), `awesome-graphql-client` 3.0.0. Sauf mention contraire, les chemins `src/…` et `dist/…` sont ceux du paquet `@vendure/dashboard` dans `node_modules`.
- Code du projet : `apps/dashboard/src/extensions`, `apps/commerce/src`, `infra/tests`, `docs/livraisons/G2/RESULTAT.md`.
- Documentation officielle de la version 3.8.0 (dépôt `vendurehq/vendure`, dossier `docs/`, consultée par Context7 et par lecture directe des fichiers au tag `v3.8.0`).
- Les opérations appelées par chaque page ont été relevées par un script qui lit les documents GraphQL des fichiers source, puis comparées au schéma du moteur et à la référence officielle. Le relevé porte sur les opérations de premier niveau (`orders`, `updateProduct`…), pas sur les champs demandés à l'intérieur.
- Rien n'a été lancé : ni le Dashboard, ni le moteur. Aucun constat n'est vérifié à l'exécution.
- La recherche [coque-dashboard-vendure.md](https://github.com/Lavic69/E-com-system-AI/blob/research/coque-dashboard-vendure/docs/recherche/coque-dashboard-vendure.md) a déjà établi ce que la coque permet et interdit. Ce document ne le refait pas.

Chaque constat porte une marque :

| Marque | Sens |
|---|---|
| **[code]** | Lu dans le code du paquet installé ou du projet |
| **[doc]** | Affirmé par la documentation, pas recoupé dans le code |
| **[amont]** | Issue, discussion ou PR du dépôt `vendurehq/vendure` |
| **[à essayer]** | Déduit de la lecture, à confirmer sur écran avant de s'y fier |

Ordres de grandeur, relatifs entre eux, à périmètre égal à celui de la page native :

| Taille | Sens |
|---|---|
| **petit** | Une liste ou un formulaire simple, quelques opérations, aucune logique propre à l'écran |
| **moyen** | Plusieurs blocs, des sélecteurs, ou un mécanisme commun à écrire une fois |
| **gros** | Une logique d'interface à réécrire (calculs, parcours en plusieurs étapes), ou un mécanisme dont dépendent presque tous les écrans |

Ces tailles viennent du volume de code natif et de la logique lue. Ce ne sont ni des délais ni des coûts. Un écran de première version peut faire moins que la page native : c'est la décision que cette recherche prépare.

Vocabulaire : « marché » désigne ici le `Channel` de Vendure, « membre » son `Administrator`, « médias » ses `Assets` (voir `docs/produit/GLOSSARY.md`).

## 1. Pages natives du Dashboard 3.8

**[code]** Les routes natives sont les fichiers de `src/app/routes/` : 56 sous `_authenticated/`, plus `login.tsx`, `forgot-password.tsx` et `reset-password.tsx`. Le menu natif est décrit dans `src/lib/framework/defaults.ts`. L'ensemble de `_authenticated/` pèse environ 31 400 lignes, dont 8 700 pour les commandes et 4 250 pour les produits.

Presque toutes les pages reposent sur deux gabarits : une liste (`ListPage`) et une fiche (`useDetailPage`). Ces gabarits et les autres mécanismes communs sont comptés une fois, en section 4. Les tailles ci-dessous supposent qu'ils existent.

Dans les tableaux, « CRUD de X » veut dire : liste `xs`, lecture `x`, `createX`, `updateX`, `deleteX` et, le cas échéant, suppression en masse `deleteXs`.

### Commandes (5 pages) : gros

Source : `_orders/`, 5 routes et 37 fichiers annexes, `orders.graphql.ts`.

| Écran (route) | Ce que le marchand y fait | Opérations de l'API d'administration | Taille |
|---|---|---|---|
| Liste (`/orders`) | Cherche par code, nom du client ou identifiant de transaction ; filtre par état ; crée une commande brouillon | `orders`, `createDraftOrder` | petit |
| Fiche (`/orders/$id`) | Lit les lignes, les taxes, le client, les adresses ; encaisse ou annule un paiement ; ajoute un paiement manuel ; prépare une expédition et la fait avancer ; rembourse et annule des articles ; change l'état de la commande ; écrit des notes | `order`, `transitionOrderToState`, `cancelOrder`, `settlePayment`, `cancelPayment`, `transitionPaymentToState`, `addManualPaymentToOrder`, `paymentMethods`, `addFulfillmentToOrder`, `fulfillmentHandlers`, `transitionFulfillmentToState`, `refundOrder`, `refundDestinations`, `settleRefund`, `setOrderCustomFields`, `addNoteToOrder`, `updateOrderNote`, `deleteOrderNote`, `globalSettings` | gros |
| Commande brouillon (`/orders/draft/$id`) | Compose une commande pour un client : articles, client, adresses, mode de livraison, code promotionnel, puis la valide ou la supprime | `order`, `addItemToDraftOrder`, `adjustDraftOrderLine`, `removeDraftOrderLine`, `setCustomerForDraftOrder`, `customers`, `customer`, `createCustomer`, `setDraftOrderShippingAddress`, `setDraftOrderBillingAddress`, `unsetDraftOrderShippingAddress`, `unsetDraftOrderBillingAddress`, `eligibleShippingMethodsForDraftOrder`, `setDraftOrderShippingMethod`, `applyCouponCodeToDraftOrder`, `removeCouponCodeFromDraftOrder`, `promotions`, `setDraftOrderCustomFields`, `transitionOrderToState`, `deleteDraftOrder`, `productVariants` | moyen |
| Modification (`/orders/$id/modify`) | Change les quantités, ajoute des articles ou un supplément, corrige les adresses, voit l'écart de prix avant de confirmer | `order`, `modifyOrder` (essai à blanc puis application), `productVariants`, `customer` | gros |
| Commande d'un vendeur (`/orders/$aggregateOrderId/seller-orders/$sellerOrderId`) | Lit la part d'un vendeur dans une commande partagée entre plusieurs vendeurs | `order` | petit |

- **[code]** La fiche de commande est le plus gros morceau du Dashboard. Le remboursement seul compte deux fichiers de 500 lignes et un de 200 (`components/refund-order-dialog.tsx`, `hooks/use-refund-order.ts`, `utils/refund-utils.ts`) : choix des lignes, quantités, frais de port, répartition entre paiements. Le moteur exécute le remboursement, l'interface calcule ce qu'elle lui demande.
- **[code]** Les états proposés au marchand viennent du moteur (`serverConfig.orderProcess`, voir section 4), pas d'une liste écrite dans l'interface.
- **[code]** La page « commande d'un vendeur » ne sert qu'à une boutique à plusieurs vendeurs. Notre configuration n'en déclare pas (`apps/commerce/src`).

### Produits et variantes (13 pages) : gros

Sources : `_products/`, `_product-variants/`, `_option-groups/`, `_facets/`, `_collections/`.

| Écran (route) | Ce que le marchand y fait | Opérations de l'API d'administration | Taille |
|---|---|---|---|
| Liste des produits (`/products`) | Cherche par nom ; supprime, duplique, affecte à un marché ou étiquette en masse ; relance l'indexation de la recherche | `products`, `deleteProducts`, `duplicateEntity`, `entityDuplicators`, `assignProductsToChannel`, `removeProductsFromChannel`, `updateProducts`, `reindex` | petit |
| Fiche produit (`/products/$id`) | Rédige nom, adresse et description par langue ; choisit les médias ; pose les valeurs de facette ; à la création, définit les options et génère les variantes | `product`, `createProduct`, `updateProduct`, `slugForEntity`, `assets`, `createAssets`, `facets`, `facetValues`, `productVariants`, `createProductOptionGroup`, `createProductOption`, `createProductVariants` | gros |
| Gérer les variantes (`/products/$id/variants`) | Ajoute ou retire un groupe d'options, ajoute une valeur, crée les variantes manquantes, renomme ou supprime une variante | `product`, `productOptionGroups`, `addOptionGroupToProduct`, `removeOptionGroupFromProduct`, `createProductOptionGroup`, `createProductOption`, `createProductVariants`, `updateProductVariant`, `deleteProductVariant` | moyen |
| Liste des variantes (`/product-variants`) | Cherche une variante dans tout le catalogue ; supprime, affecte à un marché ou étiquette en masse | `productVariants`, `deleteProductVariants`, `assignProductVariantsToChannel`, `removeProductVariantsFromChannel`, `updateProductVariants` | petit |
| Fiche de variante (`/product-variants/$id`) | Règle la référence, le prix par devise et la catégorie de taxe, le stock par emplacement et le suivi du stock, les options, les médias | `productVariant`, `createProductVariants`, `updateProductVariant`, `taxCategories`, `taxRates`, `stockLocations`, `globalSettings`, `createProductOption`, `slugForEntity` | moyen |
| Options : liste, groupe, valeur (`/option-groups`, `/option-groups/$id`, `/option-groups/$groupId/options/$id`) | Gère les groupes d'options (taille, couleur) partagés entre produits et leurs valeurs | `productOptionGroups`, `productOptionGroup`, `createProductOptionGroup`, `updateProductOptionGroup`, `deleteProductOptionGroups`, `productOptions`, `productOption`, `createProductOption`, `updateProductOption`, `deleteProductOption`, `products`, `assignProductOptionGroupsToChannel`, `removeProductOptionGroupsFromChannel` | petit |
| Facettes : liste, facette, valeur (`/facets`, `/facets/$id`, `/facets/$facetId/values/$id`) | Gère les étiquettes de classement du catalogue et leurs valeurs | CRUD de `facet`, `facetValues`, `facetValue`, `createFacetValue`, `updateFacetValue`, `deleteFacetValues`, `assignFacetsToChannel`, `removeFacetsFromChannel`, `duplicateEntity` | petit |
| Liste des collections (`/collections`) | Parcourt l'arbre des collections, les déplace, les duplique, les supprime | `collections`, `moveCollection`, `deleteCollections`, `duplicateEntity`, `assignCollectionsToChannel`, `removeCollectionsFromChannel` | moyen |
| Fiche de collection (`/collections/$id`) | Rédige la collection par langue, règle les filtres qui la remplissent, voit les variantes qu'ils retiennent avant d'enregistrer | `collection`, `createCollection`, `updateCollection`, `collectionFilters`, `previewCollectionVariants` | moyen |

- **[code]** La génération des variantes (combinaisons d'options) est calculée dans l'interface (`_products/utils/variant-combinations.ts`, `components/generate-variants-panel.tsx`) puis envoyée au moteur par `createProductVariants`.
- **[code]** La recherche plein texte du moteur (`search`) ne sert qu'à un sélecteur de produits (`src/lib/components/data-input/product-multi-selector-input.tsx`). La liste des produits filtre par nom avec `products`. Les opérations `search`, `reindex` et `pendingSearchIndexUpdates` sont déclarées par le moteur mais servies par `DefaultSearchPlugin`, présent dans notre configuration (`apps/commerce/src/plugins/index.ts`).

### Stocks (2 pages, pas d'écran de stock) : petit

| Écran (route) | Ce que le marchand y fait | Opérations de l'API d'administration | Taille |
|---|---|---|---|
| Emplacements de stock : liste et fiche (`/stock-locations`, `/stock-locations/$id`) | Crée et nomme les lieux où le stock est tenu, les affecte à un marché | CRUD de `stockLocation`, `assignStockLocationsToChannel`, `removeStockLocationsFromChannel` | petit |

- **[code]** Le Dashboard 3.8 n'a aucune page de stock. La quantité en stock se saisit par emplacement dans le bloc « stock » de la fiche de variante (`updateProductVariant` avec `stockLevels`). Le seuil de rupture global est dans les réglages généraux. La page d'accueil a un widget « stock bas » (`productVariants`).
- Un écran « Stocks », dont la navigation cible réserve la place sans écran ([#21](https://github.com/Lavic69/E-com-system-AI/issues/21)), serait donc une création, pas une reprise.

### Clients (4 pages) : moyen

| Écran (route) | Ce que le marchand y fait | Opérations de l'API d'administration | Taille |
|---|---|---|---|
| Liste des clients (`/customers`) | Cherche un client, en supprime | `customers`, `deleteCustomers` | petit |
| Fiche client (`/customers/$id`) | Corrige l'identité, gère les adresses et les groupes, lit ses commandes, écrit des notes | `customer`, `createCustomer`, `updateCustomer`, `deleteCustomer`, `createCustomerAddress`, `updateCustomerAddress`, `deleteCustomerAddress`, `addCustomersToGroup`, `removeCustomersFromGroup`, `customerGroups`, `addNoteToCustomer`, `updateCustomerNote`, `deleteCustomerNote`, `countries` | moyen |
| Groupes de clients : liste et fiche (`/customer-groups`, `/customer-groups/$id`) | Crée des groupes, y ajoute ou en retire des clients | CRUD de `customerGroup`, `addCustomersToGroup`, `removeCustomersFromGroup` | petit |

- **[code]** La fiche client affiche les deux champs personnalisés que notre plugin de catalogue ajoute au client (`preferredLanguage`, `contactPreference`, `apps/commerce/src/plugins/catalogue/catalogue.plugin.ts`). Ce sont les seuls champs personnalisés du projet.

### Promotions (2 pages) : moyen

| Écran (route) | Ce que le marchand y fait | Opérations de l'API d'administration | Taille |
|---|---|---|---|
| Liste (`/promotions`) | Cherche, duplique, supprime, affecte à un marché | `promotions`, `deletePromotions`, `duplicateEntity`, `assignPromotionsToChannel`, `removePromotionsFromChannel` | petit |
| Fiche (`/promotions/$id`) | Nomme la promotion, fixe ses dates, son code et ses limites d'usage, compose ses conditions et ses effets | `promotion`, `createPromotion`, `updatePromotion`, `promotionConditions`, `promotionActions` | moyen |

- **[code]** Conditions et effets sont des « opérations configurables » : le moteur en publie la liste et les arguments, l'interface en déduit le formulaire. Ce mécanisme sert aussi à la livraison, au paiement et aux collections (section 4).

### Médias (2 pages) : moyen

| Écran (route) | Ce que le marchand y fait | Opérations de l'API d'administration | Taille |
|---|---|---|---|
| Bibliothèque (`/assets`) | Envoie des fichiers, cherche, filtre par étiquette, gère les étiquettes, supprime | `assets`, `createAssets`, `deleteAssets`, `tags`, `createTag`, `updateTag`, `deleteTag` | moyen |
| Fiche d'un média (`/assets/$id`) | Renomme, étiquette, règle le point focal de l'image, lit ses dimensions | `asset`, `updateAsset` | petit |

- **[code]** La même galerie sert de sélecteur de médias dans les fiches produit, variante et collection (`src/lib/components/shared/asset/`, environ 2 300 lignes). Elle est comptée en section 4.

### Réglages (15 pages) : moyen, par le nombre

| Écran (route) | Ce que le marchand y fait | Opérations de l'API d'administration | Taille |
|---|---|---|---|
| Marchés : liste et fiche (`/channels`, `/channels/$id`) | Crée un marché, fixe sa langue, ses devises, ses zones de taxe et de livraison, les prix taxes comprises ou non | CRUD de `channel`, `zones`, `sellers`, `globalSettings`, `getSettingsStoreValue`, `setSettingsStoreValue` (couleur du marché) | moyen |
| Modes de livraison : liste et fiche (`/shipping-methods`, `/shipping-methods/$id`) | Définit un mode, son calcul de prix et ses conditions ; essaie un mode sur une commande fictive | CRUD de `shippingMethod`, `shippingCalculators`, `shippingEligibilityCheckers`, `fulfillmentHandlers`, `testShippingMethod`, `testEligibleShippingMethods`, `assignShippingMethodsToChannel`, `removeShippingMethodsFromChannel` | moyen |
| Modes de paiement : liste et fiche (`/payment-methods`, `/payment-methods/$id`) | Active un mode de paiement, choisit son traitement et ses conditions | CRUD de `paymentMethod`, `paymentMethodHandlers`, `paymentMethodEligibilityCheckers`, `assignPaymentMethodsToChannel`, `removePaymentMethodsFromChannel` | moyen |
| Catégories de taxe : liste et fiche (`/tax-categories`, `/tax-categories/$id`) | Nomme les catégories (taux normal, réduit) | CRUD de `taxCategory` | petit |
| Taux de taxe : liste et fiche (`/tax-rates`, `/tax-rates/$id`) | Fixe un taux pour une catégorie et une zone | CRUD de `taxRate`, `taxCategories`, `zones` | petit |
| Pays : liste et fiche (`/countries`, `/countries/$id`) | Active les pays livrables, les nomme par langue | CRUD de `country` | petit |
| Zones : liste et fiche (`/zones`, `/zones/$id`) | Regroupe des pays en zones | CRUD de `zone`, `addMembersToZone`, `removeMembersFromZone` | petit |
| Réglages généraux (`/global-settings`) | Choisit les langues disponibles, le suivi du stock par défaut, le seuil de rupture | `globalSettings`, `updateGlobalSettings` | petit |

- **[code]** L'outil d'essai des modes de livraison compte à lui seul dix fichiers (`_shipping-methods/components/test-*.tsx` et leurs deux auxiliaires).

### Membres et rôles (5 pages) : petit à moyen

| Écran (route) | Ce que le marchand y fait | Opérations de l'API d'administration | Taille |
|---|---|---|---|
| Membres : liste et fiche (`/administrators`, `/administrators/$id`) | Crée un membre, lui donne ses rôles, change son mot de passe | CRUD de `administrator`, `roles` | petit |
| Rôles : liste et fiche (`/roles`, `/roles/$id`) | Compose un rôle : permissions cochées dans une grille, marchés concernés | CRUD de `role`, `channels` | moyen |
| Profil (`/profile`) | Change son nom, son adresse de courriel, son mot de passe, sa photo | `activeAdministrator`, `updateActiveAdministrator`, `setActiveAdministratorAvatar` | petit |

- **[code]** La grille des permissions se construit à partir de la liste que publie le moteur (`serverConfig.permissions`), qui contient déjà les permissions de nos plugins (`ReadContent`, `PublishSite`, `ReadMeasurement`…). Elle n'est écrite nulle part dans l'interface.

### Technique (7 pages) : petit

| Écran (route) | Ce que le membre y fait | Opérations de l'API d'administration | Taille |
|---|---|---|---|
| File des tâches (`/job-queue`) | Suit les tâches de fond, en annule | `jobs`, `jobQueues`, `cancelJob` | petit |
| Tâches planifiées (`/scheduled-tasks`) | Active, désactive ou lance une tâche planifiée | `scheduledTasks`, `updateScheduledTask`, `runScheduledTask` | petit |
| Magasin de réglages (`/settings-store`) | Lit et corrige des réglages techniques enregistrés | `settingsStoreFieldDefinitions`, `getSettingsStoreValue`, `setSettingsStoreValue` | petit |
| Clés d'API : liste et fiche (`/api-keys`, `/api-keys/$id`) | Crée une clé pour un programme, la renouvelle, la supprime | `apiKeys`, `apiKey`, `createApiKey`, `updateApiKey`, `rotateApiKey`, `deleteApiKeys`, `activeAdministrator` | petit |
| Vendeurs : liste et fiche (`/sellers`, `/sellers/$id`) | Gère les vendeurs d'une boutique à plusieurs vendeurs | CRUD de `seller` | petit |

### Page d'accueil et pages hors session (4 pages)

| Écran (route) | Ce que le marchand y fait | Opérations de l'API d'administration | Taille |
|---|---|---|---|
| Accueil « Insights » (`/`) | Lit six widgets sur une période : indicateurs de vente, dernières commandes, résumé des commandes, meilleurs produits, stock bas, derniers clients ; réorganise la grille | `dashboardMetricSummary`, `orders`, `productVariants`, `customers` | moyen |
| Connexion (`/login`) | Entre son identifiant et son mot de passe | `login`, puis `me` et `activeAdministrator` | petit |
| Mot de passe oublié, nouveau mot de passe (`/forgot-password`, `/reset-password`) | Demande un lien, choisit un nouveau mot de passe | `requestPasswordReset`, `resetPassword` | petit |

- **[code]** La navigation cible garde l'entrée « Vue d'ensemble » sur `/` et prévoit une vue « À traiter » à dessiner ([#16](https://github.com/Lavic69/E-com-system-AI/issues/16)). La page d'accueil native n'est donc pas un modèle à reprendre.
- **[code]** Notre configuration ne déclare pas de plugin d'envoi de courriel (`apps/commerce/src/plugins/index.ts`). **[à essayer]** Le parcours « mot de passe oublié » ne peut sans doute pas aboutir aujourd'hui, faute de message envoyé.

## 2. API publique ou code propre au Dashboard ?

### Côté serveur : tout est dans l'API publique, sauf une requête

- **[code]** Les pages natives et la bibliothèque du Dashboard appellent 244 opérations de premier niveau distinctes. 243 sont déclarées par le moteur lui-même, dans `@vendure/core/dist/api/schema/admin-api/*.graphql`, qui en compte 265.
- **[doc]** Ces 265 opérations figurent toutes dans la référence officielle de la 3.8.0 ([queries](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/graphql-api/admin/queries.mdx), [mutations](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/graphql-api/admin/mutations.mdx)).
- **[code]** L'exception : `dashboardMetricSummary`, qui alimente deux widgets de la page d'accueil. Elle est ajoutée au schéma par le plugin serveur `DashboardPlugin` (`dist/plugin/api/api-extensions.js`), livré dans le paquet `@vendure/dashboard`. Retirer ce paquet du moteur retire la requête.
- **[doc]** La documentation nomme cette requête `metricSummary` et la range dans la référence de l'API. **[code]** Le code installé ne déclare que `dashboardMetricSummary`. La page de documentation est en retard sur le code.
- **[code]** Le même plugin serveur fait trois autres choses (`dist/plugin/dashboard.plugin.js`) : il sert les fichiers du Dashboard sur `/dashboard`, il déclare les permissions `ReadDashboardGlobalViews` et `WriteDashboardGlobalViews`, et il enregistre dans le magasin de réglages du moteur les quatre clés où le Dashboard range les préférences du membre (`vendure.dashboard.userSettings`, `userSavedViews`, `globalSavedViews`, `channelColors`). Aucune de ces clés n'est lue par nos plugins.
- **[code]** Les médias sont servis et redimensionnés par `AssetServerPlugin` (`@vendure/asset-server-plugin`), paquet distinct du Dashboard. L'interface native ne fait qu'ajouter des paramètres à l'adresse de l'image (`?preset=thumb`, `?w=…&h=…&mode=…`).
- **[code]** 22 opérations du moteur ne sont appelées par aucune page native, dont `importProducts`, `authenticate`, les provinces et `flushBufferedJobs`. L'interface native ne couvre donc pas toute l'API.

### Côté interface : la logique des pages est du code du Dashboard

L'API porte les règles du commerce. Mais plusieurs écrans calculent, côté interface, ce qu'ils envoient à l'API. Ce code est dans `src/app/`, que le paquet n'exporte pas (déjà établi par la recherche sur la coque). Le quitter veut dire le réécrire :

| Logique propre au Dashboard | Où | Ce qu'elle fait |
|---|---|---|
| Remboursement | `_orders/hooks/use-refund-order.ts`, `utils/refund-utils.ts` | Choix des lignes et quantités, frais de port, répartition du montant entre paiements |
| Modification de commande | `_orders/utils/use-modify-order.ts`, `components/order-modification-*.tsx` | Assemble les changements, demande un essai à blanc, présente l'écart |
| Changements d'état | `_orders/components/use-transition-order-to-state.tsx`, `state-transition-control.tsx` | Propose les états suivants permis par le moteur |
| Génération de variantes | `_products/utils/variant-combinations.ts`, `components/generate-*.tsx` | Combine les options, repère les variantes manquantes |
| Stock par emplacement | `_product-variants/utils/stock-levels.ts`, `stock-settings.ts` | Prépare les niveaux de stock à envoyer, applique le seuil global |
| Arbre des collections | `_collections/collections.tsx`, `components/move-collections-dialog.tsx` | Chargement par niveau, déplacement |
| Historique | `_orders/components/order-history/`, `_customers/components/customer-history/` | Met en récit les événements d'une commande ou d'un client |
| Listes et fiches déduites du schéma | `src/lib/framework/document-introspection/`, `page/`, `form-engine/` | Colonnes, filtres et champs de formulaire calculés à partir du schéma GraphQL lu à la construction |

- **[code]** Le dernier point est une dépendance de construction : le Dashboard lit le schéma de l'API au moment où il est compilé (`virtual:admin-api-schema`) et en déduit colonnes et formulaires. Une interface à nous qui écrit ses écrans à la main n'en a pas besoin.

## 3. Nos sept extensions

**[code]** `apps/dashboard/src/extensions` : 19 fichiers TypeScript (environ 3 300 lignes) et 5 feuilles de style (1 124 lignes), pour 23 routes.

### Ce qui les attache au Dashboard

Dix-sept noms importés de `@vendure/dashboard`, et rien d'autre du paquet :

| Dépendance | Usage relevé | Ce qu'il faut à la place |
|---|---|---|
| `defineDashboardExtension` (routes, `navSections`, `navMenuItem`, `requiresPermission`) | 7 appels, 23 routes | Un routeur et un menu à nous |
| `Page`, `PageTitle`, `PageLayout`, `PageBlock`, `FullWidthPageBlock` | 12 pages | Une enveloppe de page à nous (les gabarits de [#24](https://github.com/Lavic69/E-com-system-AI/issues/24)) |
| `Button`, `Input`, `Textarea`, `Select` et ses quatre parties | 86 boutons, 17 champs, 5 zones de texte, 3 listes déroulantes | Nos composants |
| `api.query`, `api.mutate` | 53 appels, tous avec des requêtes écrites en chaînes de caractères | Un client d'API qui pose les mêmes en-têtes (section 4) |
| `useChannel` | 13 appels : identifiant, code, langues et devises du marché actif ; changement de marché dans l'écran de mesure | Un service « marché actif » |
| `usePermissions` | 14 appels ; 15 permissions distinctes, celles du menu comprises | Un service « permissions » |
| `route.useParams()` | 5 routes à paramètre | Le routeur |

Autres attaches, hors imports :

- **[code]** Les liens entre écrans sont écrits en dur avec le préfixe `/dashboard/` (32 occurrences) et cinq navigations passent par `window.location.assign`. Deux liens visent des pages natives : « Ouvrir le produit » (`catalogue/index.tsx`) et « Ouvrir la commande » (`checkout/payments.tsx`). Un troisième renvoie vers la bibliothèque de médias native (`publication/site-editors.tsx`).
- **[code]** Les messages d'erreur lisent le code d'erreur dans `error.fieldErrors[0].extensions.code` (6 fichiers des extensions Pages et Publication). Cette forme est celle de `awesome-graphql-client`, le client que le Dashboard embarque. Un autre client doit rendre la même forme, ou ces fonctions changent d'une ligne.
- **[code]** L'aperçu privé du site (`issueStorefrontPreview`) est lié au cookie de session d'administration posé par le moteur sur son origine (`apps/commerce/src/plugins/publication/preview-grant.ts`, `publication.service.ts`). Les aperçus d'article et d'artefact (`issueArticlePreview`, `issueArtifactPreview`) n'ont pas été relus un par un. C'est une attache à la session du moteur, pas au Dashboard. **[à essayer]** Elle reste à vérifier dans une fenêtre d'application de bureau, où l'origine et les cookies ne se comportent pas forcément comme dans un navigateur.
- **[code]** Les extensions sont découvertes à la construction : chaque plugin serveur désigne son fichier d'extension par la clé `dashboard:` (`apps/commerce/src/plugins/*/*.plugin.ts`), et le plugin Vite du Dashboard compile la configuration du moteur pour les trouver. Hors Dashboard, cette clé ne sert plus.
- **[code]** Dates et montants sont formatés par `Intl` avec `fr-FR` ou `fr-BE` écrits en dur, sans passer par le Dashboard. Les textes sont en français dans le code, sans catalogue de traduction.

### Ce qui se reprend tel quel

- **[code]** Cinq fichiers n'importent rien du Dashboard, soit un quart du code : `checkout/payments.tsx` (toute la vue Paiements et sa lecture d'une commande), `operations/dossier.tsx` (toute la vue Actions), `measurement/model.ts` (types et règles d'affichage de la mesure), `content/types.ts` et `publication/site-types.ts` (types, signatures de documents, messages d'erreur).
- **[code]** `measurement/parts.tsx` n'importe que `useChannel`, pour son sélecteur de marché.
- **[code]** Les cinq feuilles de style définissent leurs propres variables de couleur et ne dépendent pas du thème du Dashboard. La carte du design prévoit toutefois de les remplacer par des composants communs ([#16](https://github.com/Lavic69/E-com-system-AI/issues/16)).
- **[code]** Toutes les requêtes GraphQL de nos extensions visent des opérations de nos plugins (`contentPages`, `checkoutOrders`, `measurementSales`…), plus `assets` du moteur. Elles ne changent pas.
- **[code]** Deux extensions, le socle et l'import catalogue, n'ont pas de feuille de style : leur mise en forme repose sur les classes utilitaires du thème du Dashboard (`text-muted-foreground`, `space-y-4`…). Elle est à refaire.

### Par extension

| Extension | Écrans | Opérations de nos plugins | Dépend du Dashboard | Se reprend tel quel | Tests | Taille du portage |
|---|---|---|---|---|---|---|
| **Socle** (`foundation.tsx`, 71 lignes) | « Vérification du socle » | `platformFoundation` | Enveloppe de page, bouton, client, permissions, classes du thème | La requête | `npm test` (`infra/dev/verify.mjs`), qui vérifie aussi le serveur Vite du Dashboard | petit |
| **Import catalogue** (`catalogue/`, 123 lignes) | « Importer des produits » : fichier CSV, aperçu, import | `catalogueImportContext`, `previewCatalogueImport`, `applyCatalogueImport` | Enveloppe, bouton, champs, liste déroulante, client, marché, permissions, classes du thème ; lien vers la fiche produit native | Les requêtes, l'enchaînement aperçu puis import | `npm run test:s10` (API) | petit |
| **Pages** (`content/`, 3 fichiers, 256 lignes) | Liste des pages et création ; dossier de page : réservation d'édition, éditeur de blocs, historique, comparaison, sélection, aperçu local | `contentPages`, `contentPage`, `createContentPage`, `acquireContentLease`, `renewContentLease`, `releaseContentLease`, `saveContentVersion`, `selectContentVersion`, `contentPreview` | Enveloppe, boutons, champs, client, marché, permissions | `types.ts`, la logique de réservation et de version, la feuille de style | `npm run test:s11` (API) ; `infra/tests/s11/browser.mjs` (navigateur) | petit |
| **Publication** (`publication/`, 7 fichiers, environ 1 440 lignes) | Aperçu du site (liste, rendu) ; Modifier par conversation (liste, conversation) ; Publication ; Navigation, Blog, Médias du site, Thème (liste et fiche chacun) ; Code du thème (liste, proposition) | Une trentaine, dont `sitePublication`, `buildSiteArtifact`, `publishSiteArtifact`, `rollbackSitePublication`, `compareSiteArtifacts`, `siteEntries`, `saveSiteVersion`, `requestPageEdit`, `approvePageEdit`, `themeCodeProposal`, `issueStorefrontPreview` | Enveloppe, boutons, champs, client, marché, permissions ; 15 routes à déclarer ; aperçus liés au cookie de session | `site-types.ts`, les éditeurs de fiches, la feuille de style | `npm run test:s21` (quatre suites API) ; cinq recettes navigateur `infra/tests/s21/browser*.mjs` | moyen |
| **Paiements** (`checkout/`, 301 lignes) | « Paiements » : liste filtrée, détail d'une commande, annulation, vérification | `checkoutOrders`, `cancelCheckoutPayment`, `runCheckoutMaintenance` | Dans `index.tsx` seulement : enveloppe, client, marché, permissions ; lien vers la fiche de commande native | `payments.tsx` en entier (237 lignes), la feuille de style | `npm run test:s20` (API) ; recette navigateur G2 | petit |
| **Actions** (`operations/`, 316 lignes) | « Actions » : liste des dossiers d'action, détail | `operationDossiers` | Dans `index.tsx` seulement : enveloppe, client, marché, permissions | `dossier.tsx` en entier (260 lignes), les types partagés avec le plugin serveur, la feuille de style | `npm run test:s12` (API) ; `infra/tests/s12/verify-ui.mjs` (navigateur) | petit |
| **Mesure** (`measurement/`, 816 lignes) | « Ventes » et « Tunnel », avec filtres de période, de marché et de devise | `measurementSales`, `measurementFunnel`, `measurementMetrics`, `measurementCollection` | Enveloppe, client, marché (lecture et changement) | `model.ts`, presque tout `parts.tsx`, la feuille de style | `npm run test:s22` (API) ; `infra/tests/s22/verify-ui.mjs` et recette navigateur G2 | petit |

Les lignes comptées sont celles des fichiers TypeScript, feuilles de style à part.

### Les tests

- **[code]** Aucun test ne vit dans `apps/dashboard`. Les extensions n'ont pas de tests unitaires.
- **[code]** Les suites de `npm run test:all` (`package.json`) interrogent l'API d'administration avec un client de test (`infra/tests/s10/runtime.mjs`, `apiClient`). Elles ne passent pas par le Dashboard et restent valables telles quelles. D'après `docs/livraisons/G2/RESULTAT.md` : S10 23 cas, S11 19, S12 17, S20 33, S21 61 en quatre suites, S22 18, G1 15, G2 11.
- **[code]** Trois attaches au Dashboard dans `test:all` : `npm run typecheck` et `npm run build` portent sur le workspace `@ecom/dashboard`, et la recette du socle (`infra/dev/verify.mjs`) attend le serveur Vite du Dashboard sur `/dashboard/` et vérifie qu'il refuse de servir un fichier privé.
- **[code]** Neuf recettes navigateur (Playwright, hors `test:all`) pilotent le vrai Dashboard : `infra/tests/s11/browser.mjs`, `s12/verify-ui.mjs`, cinq fichiers `s21/browser*.mjs`, `s22/verify-ui.mjs`, `g2/browser.mjs`. Toutes entrent par le formulaire de connexion natif (champs « Email » et « Password », bouton « Sign in », ou `#field-username`), puis ouvrent une adresse sous `/dashboard/`. Les cinq recettes S21 changent de marché par le sélecteur de la coque (« Default channel »).
- **[code]** Une fois sur nos pages, ces recettes s'appuient sur nos intitulés et nos classes (`.msr-screen`, `.cko-list`, `.sfp-facts`, bouton « Préparer le rendu privé »). Ces vérifications tiennent si le balisage et les textes sont conservés. Taille de l'adaptation : **moyen**, concentrée sur l'entrée (connexion, marché, adresses).

## 4. Services fournis par le Dashboard, à remplacer

**[code]** Le Dashboard enveloppe toutes les pages dans neuf fournisseurs (`src/app/app-providers.tsx`) : traduction, cache des requêtes, réglages du membre, thème, session, configuration du serveur, formats, marché, alertes. Le tableau sépare ce que nos sept extensions utilisent déjà de ce que seules les pages natives demandent.

| Service | Ce que fait le Dashboard | Nécessaire à nos extensions | Nécessaire aux pages natives refaites | Taille |
|---|---|---|---|---|
| **Client d'API** | Envoie chaque requête à l'API d'administration avec le jeton de session (`Authorization: Bearer`), le jeton du marché (en-tête `vendure-token`), la langue de contenu (`?languageCode=`), la langue d'interface (`Accept-Language`) et l'en-tête `Apollo-Require-Preflight` ; relit le jeton renvoyé dans `vendure-auth-token` ; envoie aussi les cookies (`src/lib/graphql/api.ts`) | oui | oui | petit |
| **Connexion et session** | Formulaire de connexion, `login` et `logout`, lecture de `me` et `activeAdministrator`, redirection vers la connexion si la session manque, vidage du cache à la déconnexion, mot de passe oublié (`src/lib/providers/auth.tsx`, `src/app/routes/_authenticated.tsx`, `login.tsx`) | oui | oui | moyen |
| **Permissions** | Lit les permissions du membre marché par marché dans `me.channels[].permissions` ; `usePermissions`, `PermissionGuard`, filtrage du menu (`src/lib/hooks/use-permissions.ts`) | oui | oui | petit |
| **Marché actif** | Sélecteur dans la coque, marchés permis au membre, jeton rangé dans le navigateur, rechargement de toutes les données au changement, retour à un marché valide si le jeton ne vaut plus (`src/lib/providers/channel-provider.tsx`) | oui | oui | moyen |
| **Configuration du serveur** | Une requête au démarrage : langues disponibles, précision des montants, états de commande et transitions, types de fichiers acceptés, liste des permissions, champs personnalisés (`src/lib/providers/server-config.tsx`) | non | oui | petit |
| **Langue d'interface** | Catalogues Lingui, langue choisie par membre, traductions des plugins (`src/lib/providers/i18n-provider.tsx`, `virtual:plugin-translations`) | non : nos écrans sont écrits en français | seulement si l'interface doit exister en plusieurs langues | petit en français seul, moyen sinon |
| **Formats** | Montants, nombres, dates, noms de langue et de devise par `Intl`, selon la région du membre et la précision du serveur (`src/lib/hooks/use-local-format.ts`) | non : `Intl` appelé directement | oui | petit |
| **Langue de contenu** | Choix de la langue dans laquelle on rédige ; champs traduisibles des fiches ; gestion des langues d'un marché (`TranslatableFormFieldWrapper`, `src/lib/components/layout/manage-languages-dialog.tsx`) | non : nos plugins gèrent leurs langues | oui, pour produits, collections, facettes, promotions, modes de livraison et de paiement, pays | moyen |
| **Champs personnalisés** | Formulaire généré pour chaque champ ajouté par un plugin, selon son type (dix types, dont relation et structure), ses droits et sa lecture seule (`CustomFieldsForm`, `src/lib/components/data-input/`) | non | oui à parité ; le projet n'en a que deux, de type texte à choix, sur le client | moyen à parité, petit pour nos deux champs |
| **Envoi et choix de médias** | Envoi en plusieurs parties avec progression et annulation (`api.uploadWithProgress`), contrôle des types acceptés, galerie avec recherche et étiquettes, sélecteur dans les fiches, point focal (`src/lib/components/shared/asset/`) | non : « Médias du site » lit seulement `assets` | oui, dès qu'un marchand ajoute une image à un produit | moyen |
| **Listes** | Pagination, tri, recherche, filtres, colonnes au choix, vues enregistrées, actions en masse, le tout branché sur les options de liste de l'API (`ListPage`, `src/lib/components/data-table/`, environ 5 000 lignes) | non : nos listes sont simples | oui, 25 listes | gros à parité |
| **Fiches** | État du formulaire, validation, création ou mise à jour, alerte avant de quitter une saisie non enregistrée, retour à la liste si la fiche n'existe plus (`useDetailPage`, `src/lib/framework/page/`, `layout-engine/`) | non : Pages et Publication ont leur propre garde `beforeunload` | oui, une trentaine de fiches | moyen |
| **Règles paramétrables** | Formulaire déduit des arguments que publie le moteur pour une condition, un effet, un calcul de port, un traitement de paiement, un filtre de collection (`src/lib/framework/form-engine/`, `configurable-operation-*`) | non | oui : promotions, livraison, paiement, collections | moyen |
| **Texte mis en forme** | Éditeur pour les descriptions (TipTap) | non | oui : produit, collection, promotion | moyen |
| **Historique et notes** | Fil des événements d'une commande ou d'un client, avec notes (`HistoryTimeline`) | non | oui : commande, client | petit |
| **Réglages du membre** | Langue, région, thème, marché actif, colonnes et vues des listes, disposition de l'accueil ; rangés dans le navigateur et recopiés dans le magasin de réglages du moteur sous une clé déclarée par `DashboardPlugin` (`src/lib/providers/user-settings.tsx`) | non, sauf le marché actif | selon ce qu'on garde | petit |
| **Coque** | Menu, fil d'Ariane, titre d'onglet, raccourcis clavier, notifications, cloche d'alertes, suivi des tâches de fond (`src/lib/components/layout/`, `framework/nav-menu/`, `framework/alert/`) | oui | oui | moyen |
| **Service des fichiers et construction** | `DashboardPlugin` sert l'application sur `/dashboard` ; le plugin Vite compile la configuration du moteur, découvre les extensions et lit le schéma (`dist/plugin/`, `dist/vite/`) | oui : c'est ce qui assemble nos sept extensions | sans objet | petit pour nos écrans |

- **[doc]** Les trois manières de porter la session sont prévues par le moteur : cookie, jeton `Bearer`, clé d'API (`authOptions.tokenMethod`, [référence](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/typescript-api/auth/auth-options.mdx)). **[code]** Notre configuration accepte les deux premières (`apps/commerce/src/foundation-config.ts`, `tokenMethod: ['bearer', 'cookie']`). Le Dashboard utilise les deux à la fois : jeton rangé dans le navigateur et cookies envoyés.
- **[doc]** Le jeton de marché et la langue passent par l'en-tête `vendure-token` et le paramètre `languageCode` ([guide des marchés](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/core-concepts/channels/index.mdx), [guide de connexion à l'API](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/storefront/connect-api/index.mdx)). Ce sont des contrats du moteur, pas du Dashboard.
- **[code]** Notre configuration n'autorise que deux origines à appeler l'API avec les cookies : celle du Dashboard et celle de l'API (`apps/commerce/src/foundation-config.ts`, `cors`). **[à essayer]** Une interface servie depuis une autre origine devra y être ajoutée.
- **[code]** Les permissions affichées par l'interface ne protègent rien : le moteur les vérifie à chaque requête. Nos extensions le disent déjà (`publication/conversation.tsx`, `measurement/index.tsx`).

Ce que les sept extensions demandent, en tout : client d'API, connexion et session, permissions, marché actif, coque avec routeur, et l'assemblage. Tout le reste du tableau n'est nécessaire que pour refaire des pages natives.

## 5. Écrans du parcours démontré en G2

Source : `docs/livraisons/G2/RESULTAT.md`, `infra/tests/g2/verify.mjs`, `infra/tests/g2/browser.mjs`, `infra/tests/g1/verify.mjs`.

**[code]** Le parcours G2 est prouvé surtout par l'API. La recette navigateur n'ouvre dans l'administration que la connexion, puis quatre écrans à nous : Ventes, Tunnel, Paiements, Publication. Le tableau distingue ce qui a été traversé à l'écran de ce qui a été posé par l'API.

| Étape du parcours | Écran concerné | À nous ou natif | Dans la démonstration G2 | Taille |
|---|---|---|---|---|
| Entrer | Connexion | natif (coque) | À l'écran | petit, plus le service de session |
| Choisir le marché | Sélecteur de marché | natif (coque) ; l'écran Ventes a aussi le sien | À l'écran, par le sélecteur de l'écran Ventes | compris dans le service « marché actif » |
| **Produit créé** | Importer des produits | à nous | Par l'API (`applyCatalogueImport`) ; écran recetté dans le lot S10 (`docs/livraisons/S10/RECETTE_UI.md`) | petit |
| | Fiche produit, fiche de variante (prix, stock), médias | natif | Par l'API (`updateProductVariants`, `createAssets`) ; jamais à l'écran | gros, moyen, moyen |
| Marché prêt à vendre | Pays, zones, taux de taxe, mode de livraison, mode de paiement, rôles | natif | Par l'API (`createCountry`, `createZone`, `createTaxRate`, `createShippingMethod`, `createPaymentMethod`) ; jamais à l'écran | petit à moyen chacun |
| **Page publiée** | Pages (dossier de page) | à nous | Par l'API (`createContentPage`, `saveContentVersion`, `selectContentVersion`) ; écran éprouvé par la recette navigateur S11 | petit |
| | Actions (dossier d'action) | à nous | Par l'API ; la page publiée a été écrite par une action approuvée en G1 | petit |
| | Publication | à nous | **À l'écran**, aux quatre dimensions ; publication elle-même par l'API (`publishSiteArtifact`) | compris dans la publication, moyen |
| Achat d'essai | Site de vente | hors administration | À l'écran, quatre achats | sans objet |
| **Achat d'essai visible** | Paiements | à nous | **À l'écran** : la commande passée, payée, message remis | petit |
| | Fiche de commande | natif | Par l'API (`orders`) ; le lien « Ouvrir la commande » n'est pas suivi | gros |
| **Mesure** | Ventes, Tunnel | à nous | **À l'écran**, chiffres comparés à ceux de l'API | petit |

- **[code]** Aucune page native n'est donc traversée à l'écran par le parcours G2, hors connexion et coque. Pour le rejouer dans une interface à nous, il suffit des écrans de nos extensions et des services qu'elles demandent (fin de section 4).
- **[code]** Les pages natives deviennent nécessaires dès que le marchand doit faire à la main ce que la recette fait par l'API : créer ou corriger un produit hors import, ajouter une image, régler un stock, préparer un marché, donner un rôle à un membre. `RESULTAT.md` le note pour les rôles (« s'attribuent dans l'administration ») et pour les marchés (« ne sont pas créés par `npm run dev` »).
- **[code]** Les écrans « Modifier par conversation » et « Code du thème » ne sont pas visités par la recette G2 et leurs fonctions sont inactives dans la composition commune (`RESULTAT.md`, « Ce qui reste simulé ou désactivé »).

## Récapitulatif

| Élément | Taille |
|---|---|
| Nos sept extensions, portées hors Dashboard | six petites, une moyenne (publication) |
| Services qu'elles demandent : client d'API, session, permissions, marché actif, coque, assemblage | petit à moyen chacun |
| Recettes navigateur à rebrancher | moyen |
| Commandes | gros : fiche et modification |
| Produits et variantes | gros : fiche produit ; moyen : variantes, collections |
| Stocks | petit ; un écran de stock serait une création |
| Clients | moyen |
| Promotions | moyen |
| Médias | moyen |
| Réglages | moyen par le nombre : quinze pages, la plupart petites |
| Membres et rôles | petit, sauf la grille des permissions |
| Technique | petit |
| Mécanismes communs des pages natives : listes, fiches, règles paramétrables, médias, langue de contenu, texte mis en forme, champs personnalisés | gros pour les listes, moyen pour les autres |

## Ce qui n'a pas été établi

- Tout le comportement réel : rien n'a été lancé. Les opérations sont relevées par lecture du code, pas observées sur le réseau.
- Le détail des champs demandés par chaque page. Le relevé s'arrête aux opérations de premier niveau. Il repose sur un script à expressions régulières : les totaux (244, 243, 265) sont fiables à quelques unités près, et une requête composée à l'exécution peut lui échapper.
- L'effort réel. Les tailles sont un jugement relatif tiré du volume de code natif et de la logique lue, à parité avec la page native. Elles ne disent rien d'une version réduite d'un écran.
- Quels écrans natifs la première version doit refaire. C'est la décision que ce document prépare.
- Ce qui remplace les composants de `@vendure-io/ui` et les gabarits de page : renvoyé à la carte du design et au ticket des gabarits.
- Le comportement de la session, des cookies et des origines autorisées dans une application de bureau, et celui des aperçus privés liés au cookie de session.
- Si le parcours « mot de passe oublié » fonctionne aujourd'hui, faute de plugin d'envoi de courriel dans la configuration.
- Ce que deviennent les réglages du membre déjà enregistrés sous les clés `vendure.dashboard.*` si `DashboardPlugin` est retiré du moteur.
- Si s'inspirer du code des pages natives pour les réécrire pose une question de licence : cela relève de la recherche sur la licence, pas de celle-ci.
- Les changements de l'API d'administration prévus pour Vendure 4.0.
- Le nombre exact de lignes à reprendre dans chaque recette navigateur.

## Sources

Code installé (lecture seule) :

- `@vendure/dashboard` 3.8.0 : `src/app/routes/` (toutes les routes, leurs fichiers `*.graphql.ts`, `components/`, `hooks/`, `utils/`) ; `src/app/app-providers.tsx`, `routeTree.gen.ts` ; `src/lib/framework/defaults.ts` ; `src/lib/graphql/api.ts`, `common-operations.ts`, `settings-store-operations.ts` ; `src/lib/providers/` (`auth.tsx`, `channel-provider.tsx`, `server-config.tsx`, `user-settings.tsx`) ; `src/lib/hooks/` (`use-permissions.ts`, `use-local-format.ts`, `use-saved-views.ts`, `use-channel-colors.ts`) ; `src/lib/components/shared/`, `data-input/`, `data-table/`, `layout/` ; `src/lib/framework/` (`page/`, `form-engine/`, `document-introspection/`, `dashboard-widget/`, `alert/`) ; `dist/plugin/dashboard.plugin.js`, `api/api-extensions.js`, `channel-colors.js` ; `package.json`.
- `@vendure/core` 3.8.0 : `dist/api/schema/admin-api/*.graphql`, `dist/api/schema/common/*.graphql`, `dist/api/resolvers/admin/search.resolver.js`.
- `awesome-graphql-client` 3.0.0 : `src/GraphQLRequestError.ts`.

Projet :

- `apps/dashboard/src/extensions/` (les sept extensions), `apps/dashboard/package.json`, `apps/dashboard/vite.config.mts`.
- `apps/commerce/src/vendure-config.ts`, `foundation-config.ts`, `plugins/index.ts`, `plugins/*/*.plugin.ts`, `plugins/publication/preview-grant.ts`, `publication.service.ts`.
- `infra/tests/` (suites API et recettes navigateur), `infra/dev/verify.mjs`, `package.json`.
- `docs/livraisons/G2/RESULTAT.md`, `docs/produit/GLOSSARY.md`.
- Recherche [coque-dashboard-vendure.md](https://github.com/Lavic69/E-com-system-AI/blob/research/coque-dashboard-vendure/docs/recherche/coque-dashboard-vendure.md) (branche `research/coque-dashboard-vendure`).
- Tickets [#16](https://github.com/Lavic69/E-com-system-AI/issues/16), [#21](https://github.com/Lavic69/E-com-system-AI/issues/21), [#31](https://github.com/Lavic69/E-com-system-AI/issues/31).

Documentation officielle (tag `v3.8.0`) :

- [Référence de l'API d'administration, requêtes](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/graphql-api/admin/queries.mdx)
- [Référence de l'API d'administration, mutations](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/graphql-api/admin/mutations.mdx)
- [Référence `AuthOptions`](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/typescript-api/auth/auth-options.mdx)
- [Référence `DashboardPlugin`](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/core-plugins/dashboard-plugin/index.mdx)
- [Guide « Connect to the API »](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/storefront/connect-api/index.mdx)
- [Guide « Channels »](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/core-concepts/channels/index.mdx)
- [Guide « Settings Store »](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/developer-guide/settings-store/index.mdx)
