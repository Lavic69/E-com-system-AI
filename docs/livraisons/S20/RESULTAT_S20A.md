# Livraison S20a — Panier, devis et réservation de stock

> Compte rendu de la première moitié de S20, conservé tel que livré le 29 novembre 2026 (commit `d613da3`). La livraison complète et à jour est [RESULTAT.md](RESULTAT.md). Trois points ont changé depuis : la retenue connaît les états `payment_pending` et `uncertain` ; l'index d'unicité porte sur les trois états qui immobilisent le stock ; la limite « paiement réel non couvert » et le raccordement 6 sont traités par S20b.

29 novembre 2026. Première moitié de S20 (étapes 1 à 3 de la [fiche](../../pilotage/missions/S20-checkout.md)) : réalisée et vérifiée dans une composition de recette propre au lot. L'appel de paiement, l'idempotence, les webhooks et les notifications restent à S20b. Aucun écran d'administration n'est livré.

| Champ | Valeur |
|---|---|
| branche | `timon/task/108ce608-8158-4330-b389-59dd8b73c2e7` (la fiche prévoyait `feat/s20-checkout`) |
| base_sha | `f861ebe9acc091ef33d3ff4f6a3d1c1ca03a2257`, fusion de la PR G1 #1, identique à `.local-coordination/v2-base.json` |
| répertoire | `/Users/lavic/.timon/worktrees/108ce608-8158-4330-b389-59dd8b73c2e7` |
| commits | `58ad4c4c68113a510b422ec2387027df697a56f7` (code et recette), puis le commit de cette livraison |
| push | Non effectué |
| destination_integration | Branche d'intégration de la vague V2 (G2), par l'intégrateur |

## Réalisé

Le plugin `apps/commerce/src/plugins/checkout/` s'appuie sur les commandes, clients, taxes, prix et mouvements de stock de Vendure 3.8.0. Il n'ajoute qu'une table, `checkout_reservation`.

**Devis.** `checkoutQuote(context)` (Shop API) rend le devis de la commande active : lignes, livraison, net, taxe, total en unités mineures, marché, et une empreinte `sha256:`. Les montants sont ceux du moteur, recalculés à chaque demande tant que le panier est modifiable. L'empreinte couvre lignes, quantités, prix, adresses, livraison, codes promotionnels et totaux ; elle ne dépend pas de l'heure.

**Contexte marché/devise.** Le marché est le canal : ses devises (EUR ou USD seulement), ses langues, et les pays de sa zone de livraison. Le client déclare devise, langue et pays ; tout écart avec la commande ou le canal est refusé (`CHECKOUT_CURRENCY_MISMATCH`, `CHECKOUT_LANGUAGE_MISMATCH`, `CHECKOUT_MARKET_MISMATCH`). Le même contrôle s'applique à la transition native vers `ArrangingPayment`.

**Réservation.** `reserveCheckout(context, fingerprint)` confirme le devis et fait entrer la commande en `ArrangingPayment`. Le plugin remplace la stratégie d'allocation : le stock est alloué à cette entrée, plus jamais à l'autorisation ni au règlement. Le processus natif de Vendure 3.8.0 verrouille alors les niveaux, relit le disponible et alloue dans la même transaction ; le plugin y inscrit la retenue (état `held`, échéance serveur, empreinte, allocations référencées). La retenue ne compte rien une seconde fois : `stockAllocated` reste la seule quantité.

**Chemins natifs couverts.** La garde est un `OrderProcess` : elle s'applique à toute entrée ou sortie de `ArrangingPayment`, quel que soit l'appelant.

| Chemin natif | Effet |
|---|---|
| `transitionOrderToState("ArrangingPayment")`, Shop ou Admin, commande brouillon comprise | Même réservation que `reserveCheckout` |
| Retour à `AddingItems` | Libération, retenue `released` |
| `transitionOrderToState("Cancelled")` et `cancelOrder` depuis `ArrangingPayment` | Libération, retenue `released` |
| Passage à `PaymentAuthorized` ou `PaymentSettled` | Retenue `confirmed`, allocation conservée, aucune seconde allocation |
| Modification de ligne en `ArrangingPayment` | Refusée par le moteur |
| `addItemToOrder` au-delà du disponible | Refusé par le moteur, qui voit l'allocation |
| Ajustement de stock par l'administration | Sérialisé par les verrous natifs avec la réservation |

**Expiration.** Une retenue échue est libérée en ramenant la commande au panier, par le même chemin qu'un retour volontaire ; elle passe à `expired`. Le traitement tourne dans l'API à cadence configurable (`sweepIntervalMs`, 30 s par défaut ; durée `reservationTtlMs`, 15 min par défaut) et peut être déclenché par `expireCheckoutReservations` (Admin API, `UpdateOrder`). Il reprend après un arrêt et supporte plusieurs exécutions simultanées.

**Avant le paiement.** Le contrôle `checkout-reservation-current`, à associer à chaque moyen de paiement, refuse avant l'appel du prestataire si la retenue manque, est échue ou si le devis a changé. `activeCheckoutReservation.quoteCurrent` donne la même information au storefront. L'Admin API liste les retenues du canal (`checkoutReservations`, `ReadOrder`).

## Vérifications

Exécutées le 29 novembre 2026 sur le commit `58ad4c4`, Node 24, PostgreSQL embarqué réel, API Vendure réelle.

| Commande | Résultat |
|---|---|
| `npm run typecheck` | Réussi, commerce et Dashboard |
| `npm run build` (avec `ECOM_SESSION_FILE=.data/v2-s20-a/session.json`) | Réussi ; avertissement hérité sur la taille du bundle |
| `node --test infra/tests/s20/checkout.test.mjs` | **17/17** : [tests.tap](preuves/tests.tap), [observations.json](preuves/observations.json) |
| `npm run test:s10` | 23/23 |
| `npm run test:s12` | 17/17 |

La recette S20 compose la configuration intégrée G1 et le plugin checkout (`infra/tests/s20/config.cjs`). Critères de la tâche :

| Critère | Preuve |
|---|---|
| SC01, une unité : une seule réservation | Six manches à deux acheteurs concurrents, par notre API, par la transition native et en mixte. À chaque fois : une retenue, un refus de disponibilité avant tout paiement, `stockOnHand` 1, `stockAllocated` 1, disponible 0, une seule allocation |
| SC01, deux unités : deux réservations | Deux retenues, deux paiements réglés, allocation 2, troisième acheteur refusé à l'ajout |
| Pas de seconde allocation au paiement | Après règlement : toujours une allocation, retenue `confirmed`, un paiement `Settled` |
| Totaux identiques à un calcul manuel | BE : 2 × 24,20 + 6,05 = 54,45 EUR, dont net 45,00 et TVA 9,45. US : 3 × 15,00 + 7,00 = 52,00 USD net, taxe 3,64, total 55,64. Lignes, livraison, adresses et quantités comparées |
| Contexte incohérent refusé | Devise, langue ou pays déclarés faux ; adresse américaine sur le marché belge, par notre API et par la transition native ; devise hors canal en paramètre natif |
| Conservée après redémarrage | Arrêt normal puis relecture ; arrêt brutal (`SIGKILL`) pendant deux réservations concurrentes : allocation et retenue validées ensemble, ou aucune |
| Libérée à l'expiration | Par le traitement seul, par deux traitements et un retour volontaire simultanés (une seule libération), et automatiquement au redémarrage après un arrêt brutal couvrant l'échéance. L'unité est ensuite réservée par un autre acheteur ; une commande payée garde son allocation |

Autres variantes de SC01 exercées : retour au panier, changement de quantité, suppression de ligne, annulations par l'administration, commande brouillon, ajustement de stock simultané. Un contrôle final compare chaque niveau de stock à la somme des retenues tenues ou confirmées.

Deux défauts trouvés par la recette et corrigés avant livraison : le contexte du traitement d'expiration n'avait pas de zone de taxe (aucune libération automatique) ; un paiement sur devis périmé n'était arrêté qu'après l'appel du prestataire, d'où le contrôle préalable.

## Migration candidate

`apps/commerce/src/plugins/checkout/migrations/1795978715265-CheckoutS20.ts`, générée par `node infra/tests/s20/generate-migration.mjs` sur une base portant les cinq migrations G1. Elle crée `checkout_reservation`, un index (`state`, `expiresAt`) et un index unique partiel : une seule retenue `held` par commande. Aucune table native n'est modifiée. La recette vérifie qu'après application il ne reste aucun écart entre le schéma et les entités.

## Données de test

Créées par l'Admin API dans `infra/tests/s20/harness.mjs` : pays BE et US, une zone et un taux par pays (21 % et 7 %, fictifs), canaux `s20-be` (fr, EUR, prix taxes incluses) et `s20-us` (en, USD, hors taxes), un emplacement, une livraison forfaitaire et deux moyens de paiement fictifs par canal, des variantes suivies sans survente. Aucun identifiant de fixture n'est un contrat.

## Raccordements demandés à l'intégrateur

1. **Registre de plugins** (`apps/commerce/src/vendure-config.ts`) : ajouter `CheckoutPlugin.init({ reservationTtlMs, sweepIntervalMs })`. Le plugin remplace `orderOptions.stockAllocationStrategy` et encadre `orderOptions.process` ; aucun autre plugin ne doit redéfinir cette stratégie.
2. **Migrations** : ajouter `plugins/checkout/migrations/*.{js,ts}` à la liste, après `PlatformActionProjection`.
3. **Manifeste racine** : `"test:s20": "node --test infra/tests/s20/checkout.test.mjs"`, à inclure dans `test:all` après le build du serveur.
4. **Lanceur commun** (`infra/dev/session.mjs`) : il ne connaît pas la mission S20. La recette crée sa propre session ; ajouter `S20: 'v2'` permettrait d'utiliser `dev:prepare`.
5. **Marchés réels** : chaque canal vendeur doit avoir une zone de livraison par défaut contenant ses pays, et une devise EUR ou USD. Sans cela, l'entrée en paiement est refusée.
6. **S20b** : associer `checkout-reservation-current` à chaque moyen de paiement créé ; vérifier `CheckoutService.paymentRefusal` avant de persister une tentative ; ajouter les états `payment_pending` et `uncertain` du contrat, que l'expiration devra épargner ; produire le format `StockReservation` de S02 (portée, révision, tentative, preuves), non émis ici.
7. **S21** : le storefront appelle `checkoutQuote`, puis `reserveCheckout` avec l'empreinte, affiche l'échéance et traite les codes `CHECKOUT_*` (portés par `extensions.code`).

Aucune dépendance ajoutée, aucun contrat commun modifié, aucun fichier partagé touché.

## Limites

- **Paiement réel non couvert.** Le moyen de paiement de la recette est fictif et synchrone. SC01 demande aussi un seul effet de paiement vers le prestataire, une confirmation suspendue et un webhook rejoué : S20b.
- **Moyen de paiement sans le contrôle préalable.** Si le devis change en `ArrangingPayment` (l'adresse y reste modifiable nativement), la garde empêche la commande de passer à payée, mais le paiement est déjà enregistré `Settled`. Observé et consigné dans `observations.json`. Le contrôle préalable ferme ce cas ; il doit être associé à chaque moyen.
- **Retenues terminées.** À la libération, les mouvements `Allocation` et `Release` de la retenue sont retirés du registre natif : la clé étrangère des mouvements empêche sinon de supprimer une ligne de panier, et une allocation périmée fausserait une libération ultérieure. La trace reste dans `checkout_reservation`.
- **Ajustement manuel sous une retenue.** Le marchand peut ramener le stock physique sous la quantité retenue ; le disponible devient négatif et la retenue subsiste. Comportement natif, constaté par la recette.
- **Périmètre testé.** Stock suivi, sans survente, un emplacement par marché, une ligne par commande, sans promotion. Plusieurs emplacements et plusieurs lignes ne sont pas testés.
- **Expiration.** Le traitement vit dans le processus API ; sans API en marche, rien n'est libéré avant son redémarrage. Les avertissements Vendure hérités (scheduler absent, pilote PostgreSQL) restent visibles.
- **Interface.** Aucun écran dans `apps/dashboard/src/extensions/checkout/` ; aucune validation UI à faire pour ce lot.
- **Intégration.** Vérifié dans la composition de recette, pas dans l'application assemblée : statut `Livré`.

## Ressources

`.data/v2-s20-a/` et PostgreSQL 5541 ont servi à générer la migration ; 4101 et 5101 sont réservés dans la session mais n'ont pas été ouverts. Les essais automatisés utilisent des ports libres et des dossiers `.data/s20-tests-*`. Tous les processus lancés sont arrêtés.

Le worktree n'avait pas de `node_modules`. Un lien symbolique vers celui du dépôt principal a été créé à sa racine, sans installation ; il n'est pas versionné. La recette S10 réécrit son rapport `docs/livraisons/S10/preuves/integration.json` : ce fichier a été remis à son état d'origine.

## Reproduire

```sh
npm run build --workspace @ecom/commerce
node --test infra/tests/s20/checkout.test.mjs
```
