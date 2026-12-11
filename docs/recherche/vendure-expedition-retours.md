# Vendure 3.8.0 : expédition, retours et remboursements partiels

Recherche pour l'issue #7 (carte #3, lot S30). Lecture du 2026-12-11, sur `main` à `4575ff7`.

## Méthode et niveau de preuve

- **Source principale** : le code de `@vendure/core` 3.8.0 et `@vendure/dashboard` 3.8.0 installés dans `node_modules` (version confirmée dans `node_modules/@vendure/core/package.json`). Les chemins cités ci-dessous sont relatifs à `node_modules/@vendure/core/dist/`, sauf mention contraire.
- **Source secondaire** : la documentation officielle, pages « Orders », « Stock Control » et « Payment » de `docs.vendure.io/guides/core-concepts/`, lues le 2026-12-11. Elle décrit les états, le fulfillment et les mouvements de stock ; elle ne dit rien des remboursements, des retours ni des échanges. Sur ces points, seul le code fait foi.
- **Limite** : tout ce qui suit vient d'une lecture statique. Aucun serveur n'a été lancé, aucune mutation exécutée. Les comportements marqués « non vérifié » sont des déductions à confirmer par un test.

## Réponse courte

Vendure 3.8.0 couvre nativement la préparation et l'expédition (fulfillments partiels, suivi par code, états de commande dérivés), l'annulation totale ou partielle avec retour au stock, le remboursement partiel par montant libre réparti sur plusieurs paiements, et la modification d'une commande payée. Il n'a **aucun objet « retour »** (pas de demande, de motif, de réception ni de contrôle de l'article), **aucun échange**, aucune demande côté client, aucune notification, et aucun lien imposé entre annulation et remboursement. Le « retour » natif se réduit à : annuler des lignes déjà expédiées (le stock remonte d'office) puis rembourser un montant.

Trois points du projet demandent du travail avant tout parcours S30 :

1. le moyen de paiement S20 n'a pas de `createRefund`, et l'interface `PaymentProvider` n'a pas de méthode de remboursement : un remboursement reste `Pending` jusqu'à un règlement manuel ;
2. le journal S12 ne reçoit aucun événement d'expédition, d'annulation ou de remboursement ;
3. la mesure S22 compare le total de l'événement de vente au total courant de la commande, que l'annulation partielle fait baisser.

## 1. Ce que le moteur fournit

### 1.1 États de commande

Source : `config/order/default-order-process.js`.

| État | Transitions autorisées |
|---|---|
| `PaymentAuthorized` | `PaymentSettled`, `Cancelled`, `Modifying`, `ArrangingAdditionalPayment` |
| `PaymentSettled` | `PartiallyShipped`, `Shipped`, `PartiallyDelivered`, `Delivered`, `Cancelled`, `Modifying`, `ArrangingAdditionalPayment` |
| `PartiallyShipped` | `Shipped`, `PartiallyDelivered`, `Cancelled`, `Modifying` |
| `Shipped` | `PartiallyDelivered`, `Delivered`, `Cancelled`, `Modifying` |
| `PartiallyDelivered` | `Delivered`, `Cancelled`, `Modifying` |
| `Delivered` | `Cancelled` seulement |
| `Modifying` | `PaymentAuthorized`, `PaymentSettled`, `PartiallyShipped`, `Shipped`, `PartiallyDelivered`, `ArrangingAdditionalPayment` |
| `ArrangingAdditionalPayment` | `PaymentAuthorized`, `PaymentSettled`, `PartiallyShipped`, `Shipped`, `PartiallyDelivered`, `Cancelled` |
| `Cancelled` | aucune |

- Aucun état `Returned`, `Refunded` ou `PartiallyRefunded`. Un remboursement ne change pas l'état de la commande.
- `Delivered` ne mène qu'à `Cancelled` : une commande livrée ne peut plus passer en `Modifying`.
- Gardes actives par défaut : `Cancelled` exige que toutes les lignes soient annulées (`checkAllItemsBeforeCancel`) ; `Shipped`, `Delivered` et leurs variantes partielles exigent des fulfillments dans l'état correspondant (`checkFulfillmentStates`). Chaque garde se désactive par `configureDefaultOrderProcess`.
- Des états supplémentaires s'ajoutent par un `OrderProcess` personnalisé (interface `OrderStates`, `service/helpers/order-state-machine/order-state.d.ts`).

### 1.2 Fulfillment (préparation et expédition)

Sources : `service/services/order.service.js` (`createFulfillment`), `config/fulfillment/default-fulfillment-process.js`, `config/fulfillment/fulfillment-handler.d.ts`, `config/fulfillment/manual-fulfillment-handler.js`, `entity/fulfillment/fulfillment.entity.d.ts`.

- **Mutation** `addFulfillmentToOrder(input: { lines: [{orderLineId, quantity}], handler })` dans l'API d'administration. Elle accepte un sous-ensemble de lignes et de quantités : les **expéditions partielles et multiples sont natives**. Refus typés : sélection vide, quantité déjà expédiée (`ItemsAlreadyFulfilledError`), stock physique insuffisant (`InsufficientStockOnHandError`), échec du handler (`CreateFulfillmentError`).
- **Entité `Fulfillment`** : `state`, `trackingCode`, `method`, `handlerCode`, `lines`, `customFields`. Rien d'autre : pas de transporteur structuré, d'URL de suivi, d'étiquette, de colis, de poids ni d'historique d'événements de transport. Ces données passent par des champs personnalisés.
- **États du fulfillment** : `Created → Pending → Shipped → Delivered`, avec `Cancelled` atteignable depuis `Pending`, `Shipped` et `Delivered`. La création fait passer tout de suite en `Pending`. Les passages suivants se font par `transitionFulfillmentToState(id, state)`. Des états s'ajoutent par `shippingOptions.customFulfillmentProcess`.
- **Report sur la commande** : quand un fulfillment passe à `Shipped` ou `Delivered`, la commande passe à `Shipped`/`PartiallyShipped` ou `Delivered`/`PartiallyDelivered` selon que toutes les quantités sont couvertes ou non.
- **`FulfillmentHandler`** : `createFulfillment(ctx, orders, lines, args)` rend `{ method, trackingCode, customFields }` et peut appeler un transporteur ; une exception annule la création. `onFulfillmentTransition(from, to, data)` peut refuser ou relayer une transition (par exemple une annulation). Chaque `ShippingMethod` porte un `fulfillmentHandlerCode`. Le seul handler fourni est `manual-fulfillment` : deux arguments facultatifs, `method` et `trackingCode`, saisis à la main. La configuration par défaut l'enregistre (`config/default-config.js`), et le projet ne la surcharge pas.
- **Suivi** : limité au champ `trackingCode`. Le type `Fulfillment` (`state`, `method`, `trackingCode`, `lines`) est exposé sur `Order.fulfillments` dans le schéma commun (`api/schema/common/order.type.graphql`), donc lisible par l'acheteur via l'API boutique. Aucune interrogation de transporteur, aucun webhook.
- **Stock** : à `Created → Pending`, création des mouvements `Sale` (le stock physique baisse, l'alloué baisse). À `Cancelled`, création de `Cancellation` (le stock physique remonte) **puis** d'une nouvelle `Allocation` : les articles redeviennent à expédier.
- **Historique** : entrées `ORDER_FULFILLMENT` et `ORDER_FULFILLMENT_TRANSITION` sur la commande.
- **Interface** : le dashboard 3.8.0 a un dialogue de fulfillment avec choix du handler et de ses arguments (`node_modules/@vendure/dashboard/src/app/routes/_authenticated/_orders/components/fulfill-order-dialog.tsx`).

Non vérifié : après l'annulation d'un fulfillment, la commande ne semble pas revenir d'elle-même de `Shipped` vers un état antérieur (aucune transition de ce type dans la table). À tester.

### 1.3 Annulation, totale ou partielle

Sources : `service/services/order.service.js` (`cancelOrder`), `service/helpers/order-modifier/order-modifier.js` (`cancelOrderByOrderLines`).

- **Mutation** `cancelOrder(input: { orderId, lines?, cancelShipping?, reason? })`. Sans `lines`, toutes les lignes sont annulées. Avec `lines`, l'annulation est partielle, à la quantité près.
- **Effet sur le stock**, calculé par ligne : la part déjà expédiée produit une `Cancellation` (le stock physique **remonte**), la part seulement allouée produit une `Release` (l'alloué baisse). Le retour au stock est **inconditionnel** : aucune option pour un article abîmé, perdu ou non revendable.
- **Effet sur la commande** : `OrderLine.quantity` est réduite (`orderPlacedQuantity` garde la quantité d'origine), les totaux sont recalculés, `cancelShipping: true` annule les frais de port par un ajustement négatif. La commande passe à `Cancelled` seulement quand toutes les lignes sont à zéro.
- **Aucun remboursement n'est créé** par `cancelOrder`. Annulation et remboursement sont deux mutations indépendantes.
- **Traces** : entrée d'historique `ORDER_CANCELLATION` (lignes, motif, port annulé), événement `OrderLineEvent` de type `cancelled`, événement `StockMovementEvent`.

### 1.4 Remboursement, total ou partiel

Sources : `service/services/order.service.js` (`refundOrder`, `settleRefund`, `getRefundDestinations`), `service/services/payment.service.js` (`createRefund`, `resolveRefundTargets`), `config/refund/default-refund-process.js`, `config/payment/refund-destination-strategy.d.ts`, `config/payment/payment-method-handler.d.ts`, `api/schema/admin-api/order.api.graphql`.

- **Mutation** `refundOrder(input: RefundOrderInput)`. Trois façons de fixer le montant :
  - `amount` : montant libre sur le paiement `paymentId`, plafonné au solde non remboursé (`RefundAmountError` sinon). C'est la voie recommandée depuis la 2.2.0. **Le remboursement partiel est donc natif**, et répétable jusqu'à épuisement du paiement.
  - `targets` : répartition explicite sur plusieurs paiements ou destinations ; toutes les cibles sont validées avant tout mouvement d'argent ; si une cible échoue après d'autres, les remboursements déjà créés sont conservés et la mutation rend `RefundIncompleteError`.
  - `lines` + `shipping` + `adjustment` : calcul par lignes, **déprécié**.
- **Lien avec les articles** : `lines` reste accepté à titre de référence et crée des `RefundLine`, mais le moteur ne vérifie pas que le montant correspond aux lignes citées, et ne rapproche pas le cumul remboursé du total courant de la commande. Le seul plafond est le solde du paiement.
- **États refusés** : `AddingItems`, `ArrangingPayment` et `PaymentAuthorized` rendent `RefundOrderStateError`. Un paiement seulement autorisé s'annule par `cancelPayment`, il ne se rembourse pas.
- **États du remboursement** : `Pending → Settled` ou `Failed`. L'état initial vient du `createRefund` du `PaymentMethodHandler`. **Si le handler n'a pas de `createRefund`, la méthode rend `false`, aucun appel n'est fait et le remboursement reste `Pending`** jusqu'à `settleRefund(id, transactionId)`, saisi par un administrateur. Les remboursements `Failed` ne comptent pas dans le solde consommé.
- **Destinations de remboursement, nouveauté 3.8.0** : `RefundDestinationStrategy` (`paymentOptions.refundDestinations`) permet d'envoyer un remboursement ailleurs que vers le moyen de paiement d'origine (avoir, carte cadeau), le solde restant prélevé sur un paiement réglé. La requête `refundDestinations(orderId)` liste les destinations par paiement. Le moteur fournit le mécanisme, **aucune destination concrète** : la liste par défaut est vide.
- **Aucun effet sur le stock** : `refundOrder` ne crée aucun mouvement de stock et ne touche pas aux quantités.
- **Traces** : `RefundEvent` (`created`), `RefundStateTransitionEvent`, entrée d'historique `ORDER_REFUND_TRANSITION`.
- **Interface** : le dialogue de remboursement du dashboard 3.8.0 propose le montant, les cibles, le motif et une case « annuler » par ligne ; il enchaîne alors `cancelOrder` et `refundOrder` (`.../_orders/hooks/use-refund-order.ts`, `components/refund-order-dialog.tsx`). Cet enchaînement est fait par l'interface, pas par le serveur : il n'est pas atomique.
- **Permissions** : toutes ces mutations demandent `UpdateOrder` (`api/resolvers/admin/order.resolver.js`). Pas de permission propre au remboursement.

### 1.5 Modification de commande

Sources : `service/helpers/order-modifier/order-modifier.js` (`modifyOrder`), types `ModifyOrderInput` dans `node_modules/@vendure/common/lib/generated-types.d.ts`.

- La commande doit être en `Modifying` (atteignable depuis `PaymentAuthorized`, `PaymentSettled`, `PartiallyShipped`, `Shipped`, `PartiallyDelivered` ; pas depuis `Delivered`).
- `modifyOrder` accepte : `addItems`, `adjustOrderLines`, `surcharges` (positifs ou négatifs), `couponCodes`, `shippingMethodIds`, changement d'adresse de livraison ou de facturation, `note`, `refunds`, et `dryRun` pour chiffrer sans écrire.
- Une baisse de quantité passe par le même code que l'annulation partielle, avec les mêmes mouvements de stock. Une hausse vérifie le stock vendable et crée les allocations.
- Si le total baisse, un remboursement est exigé (`RefundPaymentIdMissingError` sinon). S'il monte, la commande doit passer par `ArrangingAdditionalPayment` et recevoir un paiement, par exemple `addManualPaymentToOrder`. La sortie de `Modifying` est refusée tant que la modification n'est pas soldée (`checkModificationPayments`).
- Trace : entité `OrderModification` (lignes, surcharges, paiement ou remboursement lié, note) et entrée `ORDER_MODIFIED`.

### 1.6 Stock et rapprochement

Sources : `service/services/stock-movement.service.js`, `config/catalog/stock-location-strategy.d.ts`, page « Stock Control » de la documentation.

| Mouvement | Déclencheur | Effet |
|---|---|---|
| `Allocation` | selon `StockAllocationStrategy` (par défaut : sortie payée de `ArrangingPayment`) | alloué + |
| `Sale` | fulfillment `Created → Pending` | alloué −, physique − |
| `Release` | annulation d'une quantité allouée, non expédiée | alloué − |
| `Cancellation` | annulation d'une quantité expédiée, ou d'un fulfillment | physique + |
| `StockAdjustment` | correction manuelle du niveau | physique ± |

- L'énumération GraphQL `StockMovementType` contient `RETURN`, mais aucune entité ni aucun service ne crée ce mouvement dans 3.8.0 (recherche de `StockMovementType.RETURN` dans `dist/` : seule la génération des résolveurs le cite). Le retour d'article n'a pas de mouvement propre ; il emprunte `Cancellation`.
- L'emplacement de chaque mouvement vient de `StockLocationStrategy` (`forAllocation`, `forSale`, `forRelease`, `forCancellation`).
- Chaque création publie un `StockMovementEvent`.

## 2. Ce qui manque et demande un plugin

| Besoin S30 | État dans Vendure 3.8.0 | Travail à prévoir |
|---|---|---|
| Demande de retour (motif, articles, statut, date) | Absent : ni entité, ni états, ni mutation | Entité et machine d'états propres |
| Réception et contrôle de l'article, remise en stock ou non | Absent ; l'annulation remet toujours en stock | Décider du stock à la réception : `cancelOrder` si revendable, sinon annulation suivie d'un `StockAdjustment`, ou un `StockLocationStrategy.forCancellation` vers un emplacement « retours » |
| Retour d'une commande `Delivered` | Possible seulement par `cancelOrder` partiel + `refundOrder` ; la commande reste `Delivered`, ou passe `Cancelled` si tout est annulé | Accepter ce modèle, ou ajouter des états par `OrderProcess` |
| Échange | Absent. Avant `Delivered`, `modifyOrder` (baisse d'une ligne, ajout d'une autre) s'en approche ; après, rien | Nouvelle commande liée, ou états et transitions ajoutés |
| Demande de retour ou d'annulation par l'acheteur | Aucune mutation dans l'API boutique | Extension de l'API boutique |
| Transporteur, étiquette, URL et événements de suivi | `trackingCode` et `method` seulement | `FulfillmentHandler` propre + champs personnalisés sur `Fulfillment` ; le transporteur simulé de S30 se branche là |
| Remboursement réellement exécuté chez le prestataire | Dépend du `createRefund` du handler | Voir 3.1 |
| Annulation et remboursement cohérents en une opération | Deux mutations séparées, enchaînées par l'interface | Service qui les ordonne, avec reprise si la seconde échoue |
| Contrôle « montant remboursé ≤ valeur des articles rendus » | Absent ; seul le solde du paiement plafonne | Règle propre |
| Avoir, carte cadeau | Mécanisme `RefundDestinationStrategy`, sans implémentation | Hors S30 (S50) |
| Notifications d'expédition et de remboursement | Événements publiés, aucun envoi ; `@vendure/email-plugin` n'est pas installé | Abonnés aux événements + transport S12 |
| Permission distincte pour rembourser | Tout sous `UpdateOrder` | Permission personnalisée si le produit la demande |

## 3. Croisement avec les plugins du projet

### 3.1 Checkout et paiement S20

Fichiers : `apps/commerce/src/plugins/checkout/checkout.process.ts`, `checkout.service.ts`, `payment-provider.ts`, `checkout.plugin.ts`.

- **Allocation avancée, compatible avec la suite.** `ReserveAtCheckoutStrategy` alloue à l'entrée en `ArrangingPayment`. À la sortie payée, la retenue passe à `confirmed` et l'allocation native reste en place (`recordTransition`). Le fulfillment la consomme ensuite normalement (`Sale`), et l'annulation la libère normalement (`Release`), puisque le calcul natif part des lignes `Allocation`, `Sale` et `Release` de la ligne de commande. Vérifié par lecture, non exécuté.
- **Retenue `confirmed` figée.** `CheckoutReservation` ne suit plus rien après le paiement : après une annulation ou une expédition, ses `lines` et ses `allocations` ne décrivent plus le stock réel. À traiter comme un instantané du paiement, pas comme une source de rapprochement.
- **Gardes sans effet après le paiement.** `guardTransition` ne s'applique que si `ArrangingPayment` est l'état de départ ou d'arrivée. `Modifying`, `ArrangingAdditionalPayment`, `Shipped` et `Cancelled` depuis un état payé ne sont pas gardés par S20.
- **Pas de remboursement chez le prestataire.** `providerPaymentHandler` définit `createPayment` et `settlePayment`, pas `createRefund`. L'interface `PaymentProvider` a `create`, `lookup`, `cancel` et `verifyWebhook`, pas de remboursement. En l'état, `refundOrder` crée un remboursement `Pending` sans appeler personne. S30 doit donc ajouter une opération de remboursement au contrat du prestataire et au simulateur, puis soit un `createRefund`, soit garder `Pending` et régler par `settleRefund` au retour du webhook. La seconde voie ressemble au traitement actuel du paiement (aucun appel externe dans une transaction SQL, issue rapprochée).
- **Paiement complémentaire.** `providerPaymentHandler.createPayment` refuse tout appel sans autorisation de règlement posée par `CheckoutPaymentService`. Un supplément après `modifyOrder` ne passe donc pas par ce handler sans travail ; `addManualPaymentToOrder` reste disponible.
- **Incidents S20.** Les retenues `uncertain` (règlement contradictoire, `ORDER_CHANGED_AFTER_PAYMENT`) attendent une intervention : `docs/livraisons/S20/RESULTAT.md` les renvoie à un remboursement, donc à S30.

### 3.2 Journal S12

Fichiers : `apps/commerce/src/plugins/operations/journal.ts`, `apps/commerce/src/plugins/checkout/events.ts`.

- Le journal durable ne contient aujourd'hui que les événements écrits explicitement par `appendEvent` : `checkout.payment.updated`, `checkout.order.confirmed`, `checkout.confirmation.sent`, et les deux dérivés du pont de vente. Aucun plugin ne s'abonne à l'`EventBus` de Vendure pour le fulfillment, l'annulation ou le remboursement.
- Les événements natifs (`FulfillmentEvent`, `FulfillmentStateTransitionEvent`, `OrderLineEvent`, `RefundEvent`, `RefundStateTransitionEvent`, `StockMovementEvent`, `OrderStateTransitionEvent`) sont en mémoire : ils ne survivent pas à un arrêt et ne sont pas dédupliqués.
- Pour garder la règle S20 (« l'événement durable est écrit avec le changement métier »), deux voies : écrire dans le journal depuis un `FulfillmentProcess`, un `RefundProcess` et un `OrderProcess` personnalisés, dont `onTransitionEnd` s'exécute dans la transaction de la transition ; ou envelopper les mutations natives dans un service S30 qui écrit l'événement dans la même transaction. L'annulation partielle n'a pas de machine d'états : elle n'est atteignable que par la seconde voie, ou par un abonné à `OrderLineEvent`.
- Non vérifié : qu'un abonné à l'`EventBus` s'exécute bien dans la transaction d'origine pour chacun de ces événements. Les remboursements publient depuis `withTransaction` ; les autres cas sont à contrôler.
- Les notifications d'expédition et de remboursement suivent le modèle de `checkout.confirmation.sent` avec le transport email local.

### 3.3 Mesure S22

Fichiers : `apps/commerce/src/plugins/measurement/commerce.ts`, `apps/commerce/src/plugins/platform/sales-bridge.ts`.

- La mesure ne connaît que `commerce.order.placed` et `commerce.payment.observed` (états `authorized` et `settled`). `docs/livraisons/S22/RESULTAT.md` le dit : `sales.settled_amount` est un encaissement brut, un paiement annulé ou remboursé n'est pas rétrogradé.
- **Risque relevé à la lecture** : `projectFromAuthority` refuse un événement `commerce.order.placed` dont `total.minor` diffère de `order.totalWithTax` (`TOTAL_MISMATCH`). Or `cancelOrder` partiel et `modifyOrder` recalculent `totalWithTax`. Un rejeu de la mesure après une annulation partielle serait donc refusé pour une commande pourtant valide. Non exécuté : à reproduire par un test avant de décider.
- Le montant du paiement (`Payment.amount`) ne change pas lors d'un remboursement ; le contrôle `AMOUNT_MISMATCH` n'est pas touché.
- Pour un revenu net, il faudra un nouveau type d'événement (remboursement réglé, annulation) et une projection qui lit `Refund` dans Vendure, comme le fait déjà la projection des paiements.

### 3.4 Administration

`apps/dashboard` repose sur `@vendure/dashboard` 3.8.0, qui apporte déjà la fiche commande, le dialogue de fulfillment, le dialogue de remboursement avec annulation, et la page de modification. Reste à décider si S30 s'appuie sur ces écrans ou les remplace. Non vérifié : leur rendu et leur fonctionnement dans la composition du projet.

## 4. Points non vérifiés

1. Rien n'a été exécuté ; les enchaînements décrits viennent du code lu.
2. Retour d'état de la commande après annulation d'un fulfillment.
3. Calcul des quantités « expédiées » dans `cancelOrderByOrderLines` quand un fulfillment a déjà été annulé (les lignes de fulfillment ne sont pas filtrées par état à cet endroit).
4. Reproduction du `TOTAL_MISMATCH` de la mesure après annulation partielle.
5. Transaction dans laquelle s'exécutent les abonnés à l'`EventBus` pour chaque événement.
6. Comportement de la réservation S20 quand une commande passe par `Draft → ArrangingPayment` (commande créée par l'administration).
7. La documentation officielle n'a pas été parcourue en entier : seules trois pages de concepts ont été lues, et elles ne traitent pas des remboursements.

## Sources

- `node_modules/@vendure/core` 3.8.0, fichiers cités dans chaque section (lus le 2026-12-11).
- `node_modules/@vendure/dashboard` 3.8.0, dossier `src/app/routes/_authenticated/_orders/`.
- <https://docs.vendure.io/guides/core-concepts/orders/>, <https://docs.vendure.io/guides/core-concepts/stock-control/>, <https://docs.vendure.io/guides/core-concepts/payment/> (lus le 2026-12-11).
- Code du projet sous `apps/commerce/src/plugins/` et `docs/livraisons/G2/RESULTAT.md`, `docs/livraisons/S20/RESULTAT.md`, `docs/livraisons/S22/RESULTAT.md`.
