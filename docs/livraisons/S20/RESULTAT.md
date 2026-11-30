# Livraison S20 — Checkout et paiement de test

29 novembre 2026. Les deux moitiés de S20 sont livrées et vérifiées dans une composition de recette propre au lot : S20a (panier, devis, réservation de stock ; étapes 1 à 3 de la [fiche](../../pilotage/missions/S20-checkout.md)) et S20b (paiement de test, idempotence, webhooks, confirmation, écran d'administration ; étapes 4 à 6).

Le prestataire de paiement est un simulateur local. **Non testé avec le fournisseur** : aucun compte sandbox n'était disponible, aucun secret n'a été demandé, aucun paiement réel n'a eu lieu. **Validation UI en attente** : la recette Responsively n'a pas été faite, faute d'accès graphique ; l'écran a été contrôlé dans un navigateur isolé.

| Champ | Valeur |
|---|---|
| branche | `timon/task/2a193570-c326-45fd-a7f6-203f4b31ae41` (S20b). S20a : `timon/task/108ce608-8158-4330-b389-59dd8b73c2e7`, déjà intégrée |
| base_sha | `d9eefee141fe1c972157487c73941cb09c2ad046` (branche d'intégration G2, qui contient S20a `58ad4c4`). Base de vague : `f861ebe`, fusion de la PR G1 #1 |
| répertoire | `/Users/lavic/.timon/worktrees/2a193570-c326-45fd-a7f6-203f4b31ae41` |
| commits | `f63fb242b7c5130ab0009ebeb49c8487fa7d6cb1` (serveur et recette S20b), puis le commit de l'écran et de cette livraison |
| push | Non effectué |
| destination_integration | Branche d'intégration de la vague V2 (G2), par l'intégrateur |

## Réalisé en S20b

Le plugin `apps/commerce/src/plugins/checkout/` ajoute deux tables, `checkout_payment_attempt` et `checkout_notification`, et s'appuie sur le journal S12 (`s12_outbox`, `s12_inbox`). Les commandes et les paiements restent ceux de Vendure.

**Tentative et clé d'idempotence.** `payCheckout(fingerprint, method, instrument)` (Shop API) vérifie la retenue et le devis, puis écrit et valide en base la tentative `prepared` avec sa clé et le condensat de la demande figée. La retenue passe à `payment_pending`. Le marquage d'envoi (`submitted`) est validé à son tour, puis l'appel part, hors de toute transaction SQL. Aucun verrou n'est tenu pendant l'attente du prestataire.

**Issue du paiement.** Une seule fonction applique un état constaté, qu'il vienne de la réponse directe, d'une recherche ou d'un webhook. Elle est monotone : une séquence déjà dépassée ne change rien, une issue définitive ne se rouvre pas. Sur un règlement, une même transaction crée le paiement Vendure, passe la commande à `PaymentSettled`, confirme la retenue sans seconde allocation, écrit l'événement de vente et met le message de confirmation en file.

| Cas | Comportement |
|---|---|
| Paiement refusé | Tentative `declined`, aucun paiement Vendure, retenue de nouveau `held` : l'acheteur peut réessayer, avec une nouvelle clé |
| Réponse perdue | Tentative `unknown`, retenue `uncertain`, stock conservé. Aucune nouvelle tentative payante tant que l'issue est inconnue |
| Reprise | Rappeler `payCheckout` avec le même instrument reprend la tentative ouverte : recherche par la clé d'abord, renvoi avec la même clé et le même contenu seulement si le prestataire ne la connaît pas |
| Webhook répété ou ancien | Signature HMAC vérifiée sur le corps brut, puis réception dédupliquée par `receiveEvent` (consommateur `checkout-payment-v1`). Doublon, événement ancien, contenu divergent sous la même clé, montant ou version inattendus : aucun second effet |
| Expiration concurrente | À l'échéance, le rapprochement demande l'annulation idempotente. Prestataire illisible : tout reste retenu. Annulation prouvée : la retenue redevient simple et l'expiration S20a libère une fois. Règlement constaté : la commande est confirmée |
| Annulation | `cancelCheckoutPayment` (acheteur ou marchand). Si le prestataire a déjà réglé, la commande est confirmée au lieu d'être annulée |
| Règlement contradictoire | Annoncé après une clôture : incident enregistré sur la tentative, commande inchangée, aucun message |

Pendant qu'un paiement est en cours ou d'issue inconnue, la garde de transition refuse le retour au panier, l'annulation de la commande et tout autre moyen de paiement (`CHECKOUT_PAYMENT_IN_PROGRESS`).

**Chemin natif.** Le moyen de paiement `checkout-provider-payment` n'appelle personne : il inscrit un règlement déjà rapproché, dans la transaction de ce rapprochement. Appelé directement par `addPaymentToOrder`, il refuse (`CHECKOUT_PAYMENT_ATTEMPT_REQUIRED`). Le navigateur ne peut donc pas confirmer un paiement.

**Événements et confirmation.** La confirmation est émise par le processus de commande à la sortie payée de `ArrangingPayment`, quel que soit le moyen de paiement. Cette transition n'a lieu qu'une fois par commande : un seul événement `checkout.order.confirmed` et une seule ligne `checkout_notification` (contrainte unique par commande). L'envoi suit hors transaction par le transport S12 `LocalMailTransport`, avec une clé et un contenu figés ; après une interruption, il recherche le reçu avant tout renvoi.

**Rapprochement.** `runCheckoutMaintenance` (Admin API, `UpdateOrder`) rapproche les tentatives sans issue, libère les retenues échues et remet les confirmations en attente. Le même traitement tourne dans l'API à la cadence `sweepIntervalMs`.

**Écran d'administration.** `apps/dashboard/src/extensions/checkout/`, page « Paiements » dans la section des ventes (`/dashboard/checkout-payments`, permission `ReadOrder`). Une file de travail avec quatre filtres comptés (À traiter, En cours, Payées, Toutes), puis pour chaque commande trois états distincts (commande, paiement, confirmation au client), le message qui explique la suite, les tentatives, la preuve de remise et les références. Deux actions pour un rôle `UpdateOrder` : « Vérifier maintenant » et « Annuler le paiement », en deux temps. Direction S01 : ivoire, graphite, accent bleu, états par couleur et libellé, cibles de 44 px.

## Rappel de S20a

Devis serveur (`checkoutQuote`) avec empreinte, refus d'un contexte marché/devise incohérent, réservation durable (`reserveCheckout`) par allocation native à l'entrée en `ArrangingPayment`, garde de toutes les transitions natives, expiration reprenable. Détail, chemins natifs couverts et preuves : [RESULTAT_S20A.md](RESULTAT_S20A.md). Deux changements depuis : la retenue connaît les états `payment_pending` et `uncertain`, que l'expiration épargne, et l'index « une retenue par commande » porte sur les trois états qui immobilisent le stock.

## Vérifications

Exécutées le 29 novembre 2026 sur le code de cette livraison, Node 24, PostgreSQL embarqué réel, API Vendure 3.8.0 réelle, simulateur et récepteur email locaux en processus séparés.

| Commande | Résultat |
|---|---|
| `npm run typecheck` | Réussi, commerce et Dashboard |
| `ECOM_SESSION_FILE="$PWD/.data/v2-s20-a/session.json" npm run build` | Réussi ; avertissement hérité sur la taille du bundle. Avec un chemin relatif, le build du Dashboard échoue (session introuvable) : erreur de commande, pas de code |
| `npm run test:s20` | **33/33** : 17 S20a et 16 S20b. [tests.tap](preuves/tests.tap), [observations.json](preuves/observations.json), [observations-paiement.json](preuves/observations-paiement.json) |
| `npm run test:s10` | 23/23 |
| `npm run test:s12` | 17/17 |
| Écran dans un navigateur isolé | Quatre dimensions, actions, rôles et erreur réseau : [ui.json](preuves/ui.json) |

Critères de la tâche :

| Critère | Preuve |
|---|---|
| SC01 complet | Deux acheteurs concurrents sur une unité : une réservation, un refus de disponibilité avant tout débit (aucune tentative pour le perdant). Paiement gagnant en attente, redémarrage, relecture : `stockOnHand` 1, `stockAllocated` 1, disponible 0. Webhook de règlement appliqué puis rejoué : une commande payée, un paiement, une allocation, un effet chez le prestataire, un message. Avec deux unités : deux paiements |
| SC02 | Réponse perdue, échéance dépassée, prestataire illisible, trois passages concurrents du traitement : retenue `uncertain`, tentative `unknown`, alloué 1, disponible 0, autre acheteur refusé, aucune nouvelle tentative. Règlement tardif concurrent du traitement : confirmée une fois. Annulation prouvée : exactement une unité libérée ; un règlement contradictoire ensuite crée un incident sans toucher la commande ni la réservation du nouvel acheteur |
| Webhook rejoué ou désordonné | Règlement (séquence 2) avant autorisation (séquence 1), puis dix rejeux en série et dix en parallèle : 1 `applied`, 20 `duplicate`, 1 `stale`. Une commande, un paiement, un message. Signature fausse ou absente : 401. Autre compte : 403. Montant différent, version inconnue : quarantaine. Même clé, contenu différent : conflit |
| Crash entre persistance et réponse | `SIGKILL` pendant l'attente du prestataire, qui a réglé : tentative `submitted` relue, puis reprise par recherche, 1 effet, 1 création, 1 paiement, 1 message. `SIGKILL` après le marquage d'envoi, avant transmission : rien chez le prestataire, le rapprochement ne renvoie rien, l'acheteur reprend avec la même clé, 1 effet. `SIGKILL` pendant l'envoi de la confirmation : reprise par recherche, 1 message |
| Écran aux quatre dimensions | Captures à 1440×900, 1024×768, 390×844 et 360×800 dans [preuves/ui](preuves/ui/), sans débordement horizontal mesuré. **Validation UI en attente** dans Responsively |

Le bilan final de la recette vérifie aussi que chaque agrégat du journal a une séquence sans trou, qu'il y a autant de confirmations, de messages et de paiements réglés que de commandes payées, et que chaque niveau de stock égale la somme des retenues actives ou confirmées.

## Migrations candidates

Dans `apps/commerce/src/plugins/checkout/migrations/`, à appliquer dans cet ordre après les cinq migrations G1 :

1. `1795978715265-CheckoutS20.ts` (S20a) : `checkout_reservation`.
2. `1795980577919-CheckoutPaymentS20.ts` (S20b), générée par `node infra/tests/s20/generate-migration.mjs` : `checkout_payment_attempt` (clé d'idempotence unique, une seule tentative ouverte par commande), `checkout_notification` (une seule par commande et par type, clé unique), colonne `checkout_reservation.paymentAttemptId`, remplacement de l'index « une retenue `held` par commande » par « une retenue active par commande ».

Aucune table native ni table S12 n'est modifiée. La recette vérifie qu'après application il ne reste aucun écart entre le schéma et les entités.

## Scénarios exécutables

`npm run test:s20` enchaîne `infra/tests/s20/checkout.test.mjs` (S20a) et `payment.test.mjs` (S20b, chargé en fin de fichier). `node --test infra/tests/s20/payment.test.mjs` lance S20b seul. Le simulateur `infra/tests/s20/provider.mjs` choisit l'issue selon l'instrument de test :

| Instrument | Issue |
|---|---|
| `sim_ok` | Réglé immédiatement |
| `sim_declined` | Refusé |
| `sim_pending` | En attente jusqu'à un webhook |
| `sim_lost_response`, `sim_lost_pending` | Réglé ou en attente chez le prestataire, réponse coupée |
| `sim_hold_response` | Réglé, aucune réponse |

`node infra/tests/s20/dev.mjs` lance une démonstration avec des commandes dans chaque état, sur les ressources du lot.

## Schéma d'événements pour S22

Schéma de charge : [evenements.schema.json](evenements.schema.json). Le code de référence est `apps/commerce/src/plugins/checkout/events.ts` ; la recette compare chaque événement émis au schéma.

**Source.** `source.kind: server`, `source.module: checkout`, `source.accountId: null`, `payloadVersion: 1`. `eventId`, `sourceEventId` et `deduplicationKey` valent `checkout:<agrégat>:<id>:<séquence>`. `correlationId` vaut `checkout:<code de commande>`.

| Type | Agrégat et séquence | Sens |
|---|---|---|
| `checkout.order.confirmed` | `Order`, séquence 1 | Seul événement qui vaut vente. Montants du moteur, lignes, livraison, pays, référence client sans email. `orderState` distingue `PaymentSettled` de `PaymentAuthorized` |
| `checkout.payment.updated` | `PaymentAttempt`, séquence = révision, de 1 en 1 | Un par changement de la tentative. Ne vaut jamais vente ; `incident` non nul signale un cas à exclure et à traiter |
| `checkout.confirmation.sent` | `Order`, séquence 2 | Le transport local a accusé réception du message |

**Identité des consommateurs.** S20 possède `checkout-payment-v1`, qui reçoit les webhooks du prestataire (`source.kind: provider`, module `payment-simulator`, type `commerce.payment.observed`) ; S22 ne doit pas le réutiliser. S22 fournit son propre identifiant stable pour `receiveEvent` ; proposition : `measurement-checkout-v1`. Il peut utiliser `isCheckoutEvent(event)` de `events.ts` dans `accepts` et `validatePayload`, et vérifier la provenance contre `s12_outbox` comme le fait `receiveLocalAction` de G1.

**Garanties.** Chaque événement est écrit dans la transaction du changement qu'il décrit. La remise est au moins une fois. Les séquences sont sans trou par agrégat. La charge ne contient ni adresse email ni réponse brute du prestataire.

## Données de test

Créées par l'Admin API dans `infra/tests/s20/harness.mjs` : celles de S20a, plus un moyen de paiement `<canal>-provider` (handler `checkout-provider-payment`) par marché. Le secret de signature des webhooks est tiré au hasard à chaque exécution et passé par l'environnement des processus de recette. Les tables `s20_fixture_*` et `s12_fixture_mail` sont créées par le simulateur et le récepteur, jamais par une migration.

## Raccordements demandés à l'intégrateur

1. **Livraison du journal S12, à traiter avant G2.** La boucle du worker de `PlatformPlugin` remet chaque ligne de `s12_outbox` au seul consommateur des actions. Un événement du checkout y est mis en quarantaine, la remise lève `EVENT_DELIVERY_REFUSED` et la ligne reste non remise : erreurs répétées, et retard possible des événements d'actions quand les événements du checkout s'accumulent. La boucle doit aiguiller selon la source (`isCheckoutEvent`) vers le consommateur de S22, ou acquitter ces événements tant que S22 n'est pas raccordé. Non vérifié ici : la recette S20 ne démarre pas le worker.
2. **Registre de plugins** (`vendure-config.ts`) : `CheckoutPlugin.init({ reservationTtlMs, sweepIntervalMs, payment: { provider }, confirmation: { transport, connectionId, accountId, resendWhenAbsent } })`, après `OperationsPlugin`, dont il importe le service (identité de boutique). Sans `payment`, `payCheckout` refuse ; sans `confirmation`, la commande est confirmée sans message. `resendWhenAbsent` ne doit être vrai que pour un connecteur qui garantit idempotence et recherche.
3. **Migrations** : ajouter `plugins/checkout/migrations/*.{js,ts}` à la liste, après `PlatformActionProjection`.
4. **Webhook** : route `POST /checkout/payment-webhook`, hors GraphQL, sans session. Le plugin ajoute un middleware qui lit le corps brut de cette seule route. Le secret vient de la configuration du serveur, jamais du dépôt.
5. **Moyens de paiement** : créer par canal un moyen sur le handler `checkout-provider-payment`, avec le contrôle `checkout-reservation-current`.
6. **Dashboard** : l'extension est déclarée par le plugin et découverte par le build commun dès que le plugin est au registre. Elle s'inscrit dans la section native `sales` ; un regroupement S01 « Commerce » relève de la navigation commune.
7. **Manifeste racine** : rien à changer, `test:s20` couvre les deux moitiés. `infra/dev/session.mjs` ne connaît toujours pas la mission S20.
8. **Marchés réels** : chaque canal vendeur garde une zone de livraison par défaut contenant ses pays et une devise EUR ou USD (S20a).
9. **S21** : le storefront appelle `checkoutQuote`, `reserveCheckout`, puis `payCheckout` avec l'empreinte de la retenue. Un état `pending` ou `unknown` se suit par `activeCheckoutPayment` ; seul l'état de la commande (`orderByCode`) confirme l'achat. Les refus portent un code `CHECKOUT_*` dans `extensions.code`.
10. **S22** : voir la section précédente.

Aucune dépendance ajoutée, aucun contrat commun modifié, aucun fichier partagé touché.

## Décisions prises dans le lot

- **Confirmation hors dossier d'action S12.** Un dossier S12 exige une approbation humaine en V1 ; une confirmation de commande ne peut pas l'attendre. Le message utilise donc le transport, le condensat canonique et le journal de S12, avec sa propre ligne durable, sans créer de dossier ni de réserve de budget. À confirmer en G2.
- **Capture directe.** Le simulateur règle en une étape. Une autorisation observée est enregistrée comme `pending`, sans paiement Vendure.
- **Trou de séquence d'un webhook.** Chaque webhook porte l'état complet du paiement : il est appliqué de façon monotone au lieu d'attendre l'événement manquant. Sans séquence, il reste en attente du rapprochement périodique.
- **Adresse corrigée pendant le paiement.** Si le total débité égale encore celui de la commande, la confirmation a lieu. Sinon, incident `ORDER_CHANGED_AFTER_PAYMENT`.

## Limites

- **Non testé avec le fournisseur.** Le simulateur ne valide ni la signature, ni les délais, ni les états d'un prestataire réel. Le client `SimulatorPaymentProvider` ne joint que `127.0.0.1`. Un connecteur réel implémentera l'interface `PaymentProvider` et aura sa propre recette en sandbox.
- **Validation UI en attente.** Responsively non utilisé. À contrôler à 1440×900, 1024×768, 390×844 et 360×800 : les quatre filtres, une commande de chaque état, l'annulation en deux temps, « Vérifier maintenant », l'ouverture des références au clavier, l'accès refusé, l'erreur réseau. Non observés du tout : l'état vide et le message d'un rôle sans droit d'action sur un paiement ouvert.
- **Incidents sans issue automatique.** Un règlement contradictoire ou un montant divergent demande un remboursement, hors périmètre. Avec `ORDER_CHANGED_AFTER_PAYMENT`, la retenue reste `uncertain` et le stock immobilisé jusqu'à une intervention manuelle.
- **Formats S02 non émis.** Les états suivent `PaymentAttempt` et `StockReservation`, mais ces documents ne sont pas produits : il manque la version de commande et l'identifiant d'opération.
- **Webhook sans tentative connue.** Authentifié mais sans correspondance, il reçoit 202 et une ligne de journal, sans entrée dans `s12_inbox`.
- **Rejeu d'un webhook authentique.** Aucune fenêtre de temps n'est imposée à la signature : la réception dédupliquée et l'application monotone rendent le rejeu sans effet.
- **Un seul processus.** Le rapprochement et l'envoi tournent dans l'API ; sans API, rien n'avance avant son redémarrage. Deux API en parallèle n'ont pas été testées.
- **Périmètre testé.** Une ligne par commande, un emplacement par marché, sans promotion, invités seulement. Limites de S20a inchangées : mouvements d'allocation retirés à la libération, ajustement manuel sous une retenue.
- **Intégration.** Vérifié dans la composition de recette, pas dans l'application assemblée ni depuis le storefront S21 : statut `Livré`.

## Ressources

`.data/v2-s20-a/`, PostgreSQL 5541 et API 4101 ont servi à générer la migration et à la démonstration de l'écran ; 5101 est resté inutilisé, le Dashboard construit étant servi par l'API. Les essais automatisés utilisent des ports libres et des dossiers `.data/s20-tests-*`. Trois comptes d'administration jetables ont été créés dans la base de démonstration pour contrôler les rôles.

Tous les processus lancés sont arrêtés. Le lanceur de démonstration n'a pas fermé ses processus enfants quand le signal a atteint son enveloppe de shell : l'API, le simulateur et PostgreSQL du lot ont été arrêtés à la main, après vérification de leur répertoire.

Le worktree n'avait pas de `node_modules` : un lien symbolique vers celui du dépôt principal a été créé à sa racine, sans installation ; il n'est pas versionné. Le rapport `docs/livraisons/S10/preuves/integration.json`, réécrit par la recette S10, a été remis à son état d'origine.

## Reproduire

```sh
npm run build --workspace @ecom/commerce
npm run test:s20
node infra/tests/s20/dev.mjs --minutes=30   # puis http://127.0.0.1:4101/dashboard/checkout-payments
```
