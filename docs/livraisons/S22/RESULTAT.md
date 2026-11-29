# Livraison S22 : collecte, projections, rapprochement et tableaux de bord

29 novembre 2026. Première moitié de S22 (étapes 1, 2, 3 et 5 de la [fiche](../../pilotage/missions/S22-mesure.md)). Les vues du Dashboard relèvent de S22b. Le lot est livré en isolation ; son parcours sera rejoué en G2 avec une vraie commande S20 et un parcours S21.

| Champ | Valeur |
|---|---|
| lot | S22a, session C |
| branche | `timon/task/8934cddd-6670-47d0-890a-b0f424ead7ef` (branche de tâche ; la fiche prévoyait `feat/s22-mesure`) |
| base_sha | `f861ebe9acc091ef33d3ff4f6a3d1c1ca03a2257`, fusion de la PR #1, identique à `.local-coordination/v2-base.json` |
| répertoire | worktree de la tâche, `~/.timon/worktrees/8934cddd-…` |
| commits | `c65ea506aa953cefd823be94779d6949f21e4ba7` (code, tests, jeu de calcul, preuves), `63ac6d886d64d07a7f78a404e15339fe085fc8d8` (compte rendu), `71f78dc` (itération 2 : événement en avance rejouable), puis le commit de correction de l'itération 3 (reconstruction bornée au marché) |
| push | Non effectué |
| destination_integration | Intégration G2, par l'intégrateur |
| état | Livré. Pas « intégré et vérifié » : S20 et S21 sont simulés |

## Réalisé

- **Métriques versionnées.** Huit définitions en version 1 dans `metrics.ts`, lisibles par `measurementMetrics`. Chacune porte son déclencheur, sa population, son unité, son marché, sa devise, sa période, son dénominateur, son retard toléré et ses limites.
- **Collecte de navigation.** Mutation publique `collectNavigation` de la Shop API. Quatre champs, aucune URL, aucun texte libre, aucun identifiant de client ou de commande. Le marché vient du canal résolu par le serveur. L'identifiant de session n'est conservé que sous forme de condensat. Plafond par session et par jour.
- **Ventes.** Un consommateur stable, `measurement-commerce-v1`, reçoit `commerce.order.placed` et `commerce.payment.observed` par `receiveEvent`. La réception, la projection et les anomalies partagent une transaction.
- **Source de référence.** Les faits sont écrits depuis la commande et le paiement Vendure relus dans la transaction. L'événement déclenche la lecture et doit s'accorder avec elle sur le marché, la devise, le montant et l'état. Sinon rien n'est écrit et l'écart est consigné.
- **États de collecte.** `absent`, `inconsistent`, `late`, `incomplete`, `current` pour la collecte ; `zero_observed` ou `observed` pour une valeur sans réserve. Une collecte absente ne donne aucune valeur.
- **Événement non confirmé.** Un événement que Vendure ne confirme pas (règlement annoncé en avance, montant ou marché discordant) n'écrit aucun fait et reste `needs_reconciliation` ou `gap`, jamais `applied`, quelle que soit sa séquence.
- **Rapprochement.** Lecture qui compare la projection aux commandes Vendure du marché, et mutation qui rejoue les événements en attente puis consigne les écarts restants.
- **Reconstruction.** La projection (ventes ou tunnel) du marché de l'appelant est effacée et reconstruite dans une transaction depuis les réceptions conservées. Suppressions, rejeu, anomalies et compteurs retournés sont bornés au canal résolu par le serveur ; les projections des autres marchés ne sont ni lues ni réécrites.

## Critères de réussite

| Critère | Résultat |
|---|---|
| Jeu de calcul manuel égal aux projections, par marché et par devise | Vérifié en deux phases : [JEU_DE_CALCUL.md](JEU_DE_CALCUL.md), [jeu-de-calcul.json](jeu-de-calcul.json), [chiffres observés](preuves/chiffres.json). Les mêmes valeurs sont relues par l'API native de Vendure |
| Doublon, conflit, désordre, trou, événement ancien | Vérifié : aucun double revenu, aucune rétrogradation, anomalie visible dans `measurementCollection`. Un règlement annoncé avant Vendure, hors séquence ou à la séquence attendue, reste en attente puis est repris par le rapprochement |
| Reprise après redémarrage et reconstruction sans écart | Vérifié : processus tué entre réception et accusé, redémarrage de PostgreSQL, de l'API et de la remise, rejeu complet du journal, reconstruction des deux projections, marché par marché |
| Zéro observé, collecte absente, retard, période incomplète distincts | Vérifié dans l'API. Le retard et la couverture d'une période close sont obtenus en vieillissant deux dates en base (simulation, voir plus bas) |

## Définitions de métriques (version 1)

| Métrique | Déclencheur | Population | Dénominateur | Retard toléré |
|---|---|---|---|---|
| `funnel.sessions` | Tout événement de navigation accepté | Sessions distinctes par jour et par marché | aucun | 60 min |
| `funnel.product_views` | `product_view` | Sessions distinctes | `funnel.sessions` | 60 min |
| `funnel.cart_adds` | `cart_add` | Sessions distinctes | `funnel.sessions` | 60 min |
| `funnel.checkout_starts` | `checkout_start` | Sessions distinctes | `funnel.sessions` | 60 min |
| `sales.orders_placed` | Événement de commande ou de paiement d'une source enregistrée, confirmé par Vendure | Commandes dont `orderPlacedAt` est renseigné | `funnel.sessions` pour le taux de commande, unités différentes | 5 min |
| `sales.placed_amount` | Idem | Somme de `totalWithTax` | aucun | 5 min |
| `sales.settled_amount` | Paiement Vendure à l'état `Settled` | Somme des paiements réglés des commandes passées ce jour-là | aucun | 5 min |
| `sales.orders_settled` | Idem | Commandes dont les règlements couvrent le total | `sales.orders_placed` | 5 min |

Règles communes :

- **Marché.** Canal Vendure résolu par le serveur. Le canal par défaut est transversal : une commande appartient au marché de son autre canal. Une lecture faite sur le canal par défaut ne cumule pas les marchés.
- **Devise.** Une ligne par devise. Aucune somme entre EUR et USD n'est calculée ni exposée.
- **Période.** Jours UTC, bornes incluses, 92 jours au plus. La navigation est datée par la réception serveur. Les ventes sont datées par `orderPlacedAt` : un règlement tardif augmente le jour de la commande.
- **Revenu.** `sales.settled_amount` est un encaissement brut avant remboursements. Aucune marge, aucun revenu net, aucun ROAS.
- **Navigateur.** Un événement de navigation ne produit aucun fait de vente. Le taux de commande reste une fraction entre deux unités non reliées.

## Schémas

### Navigation, version 1

```json
{ "v": 1, "eventKey": "8 à 64 caractères [A-Za-z0-9_-]", "sessionId": "16 à 64 caractères [A-Za-z0-9_-]", "step": "page_view | product_view | cart_add | checkout_start" }
```

Toute autre forme est refusée par `INVALID_NAVIGATION_EVENT`. Réponse : `{ "status": "counted | duplicate | conflict | capped" }`. La clé de déduplication est `eventKey` dans le périmètre boutique + canal.

### Événements de vente, charge version 1

Enveloppe `Event` du contrat commun, inchangée.

| Type | Agrégat | Charge | Séquence |
|---|---|---|---|
| `commerce.order.placed` | `{ kind: "Order", id }` | `{ orderId, total: Money }` | `null` |
| `commerce.payment.observed` | `{ kind: "Payment", id }` | `{ paymentId, observedState: "authorized" \| "settled", amount: Money }` | 1 pour autorisé, 2 pour réglé, ou `null` si la source ne la garantit pas |

`commerce.payment.observed` reprend le type et la charge des exemples S02. La devise du montant doit être celle du périmètre. Une version de charge inconnue, une source non enregistrée ou `source.kind: browser` finissent en quarantaine.

### API d'administration

| Permission | Appels |
|---|---|
| `ReadMeasurement` | `measurementMetrics`, `measurementSales(from,to)`, `measurementFunnel(from,to)`, `measurementCollection`, `measurementReconciliation(from,to)` |
| `ManageMeasurement` | `reconcileMeasurement(from,to)`, `rebuildMeasurementProjection(projection)`, `acknowledgeMeasurementAnomaly(id)` |

Les réponses sont en JSON, comme pour S12. `measurementSales` retourne `scope`, `period`, `metricVersions`, `collection`, `containsFixtures`, `rows` (par jour et devise) et `totals` (par devise, `null` si la collecte est absente). `measurementFunnel` retourne six étapes avec `value` et `state`, les deux états de collecte et `orderRate`. `collection` porte `state`, `conditions`, `firstSeenAt`, `lastSeenAt`, `toleranceMs` et `openAnomalies`.

### Tables

`s22_order_fact`, `s22_payment_fact` (projection des ventes), `s22_nav_hit` (réceptions de navigation), `s22_funnel_unit` (projection du tunnel), `s22_source_state` (début de collecte et dernier signal), `s22_anomaly`.

## Migration candidate

`apps/commerce/src/plugins/measurement/migrations/1795979173000-MeasurementS22.ts`, classe `MeasurementS221795979173000`. Elle crée les six tables `s22_*` et ne modifie aucune table existante. Elle se place après `PlatformActionProjection1794390000000`. Elle a été appliquée après `InitialSchema` et `Operations` dans la base de test ; son application sur une copie de G1 reste à faire par l'intégrateur.

## Vérifications

| Commande | Résultat |
|---|---|
| `npm run typecheck` | Réussi, serveur et Dashboard : [typecheck.txt](preuves/typecheck.txt) |
| `npm run build` | Réussi. Lancé avec `ECOM_SESSION_FILE` pointant sur la session de test, faute de session `v0-s00-a` dans le worktree. Avertissement habituel sur la taille du bundle : [build.txt](preuves/build.txt) |
| `node --test infra/tests/s22/measurement.test.mjs` | **17/17 scénarios** (18 tests avec l'enveloppe), API 4103 et PostgreSQL 5543 : [tests.tap](preuves/tests.tap) |
| `npm run test:s12` | **17/17** : [s12.txt](preuves/s12.txt) |
| `npm run test:contracts` | **81/81** : [contracts.txt](preuves/contracts.txt) |

Le test S22 demande `npm run build --workspace @ecom/commerce` au préalable. Il lance un vrai PostgreSQL, l'API Vendure et un processus de remise séparé, puis les arrête.

Ce que les scénarios exercent :

- Droits : anonyme refusé, lecteur sans droit de gestion, rôle limité à un marché, collecte absente de l'API d'administration, périodes invalides.
- Navigation : dix charges refusées, doublon, conflit sous la même clé, plafond, même clé dans un autre marché, aucune écriture dans les commandes, les paiements ou le journal S12.
- SC03 : règlement puis doublon de transport, même événement sous un autre identifiant, autorisation ancienne reçue après le règlement.
- Source sans séquence, même clé avec un autre montant, montant différent de Vendure, paiement présenté dans un autre marché, événement navigateur annonçant un règlement, version de charge inconnue, source non enregistrée, même clé locale venant d'un autre compte.
- Provenance : événement absent du journal de sortie, événement modifié après écriture.
- Trou : règlement annoncé avant que Vendure le confirme, puis rejoué par le rapprochement après le vrai règlement.
- En avance, dans l'ordre (itération 2) : commande C, autorisation reçue en séquence 1, règlement reçu en séquence 2 alors que Vendure expose `Authorized`. La réception vaut `needs_reconciliation`, aucun règlement n'est écrit, l'anomalie est visible, une nouvelle remise ne change rien. Après le règlement dans Vendure, `reconcileMeasurement` rejoue l'événement sans nouvel envoi ni reconstruction : un seul fait `Settled`, anomalies closes, projection égale à l'autorité ; rejouer la remise donne `duplicate`.
- Reprise : `SIGKILL` après validation de la réception et avant l'accusé.
- Reconstruction bornée au marché (itération 3) : un gestionnaire `ManageMeasurement` limité au marché belge reconstruit les ventes et le tunnel. Le compteur retourné vaut 5 commandes belges, pas les 7 de la boutique. Les faits, paiements, unités de tunnel et anomalies du marché américain sont relus avec `xmin` et `ctid` avant et après : aucune ligne supprimée, réinsérée ni mise à jour. Une projection américaine abîmée à la main n'est pas restaurée par la reconstruction belge ; elle l'est depuis le canal américain, sans toucher aux lignes belges. Le même gestionnaire est refusé sur le canal américain.

## Raccordements G2

1. **Registre et migration.** Ajouter `MeasurementPlugin.init({ sources })` après `OperationsPlugin` dans `vendure-config.ts`, et le dossier `plugins/measurement/migrations` à la liste des migrations. Le plugin importe `OperationsPlugin` pour l'identité de boutique, les marchés et les transactions.
2. **Remise du journal.** `PlatformPlugin.tick` remet aujourd'hui chaque sortie à `receiveLocalAction`, qui refuse tout événement hors `operations.*` : un événement de vente y resterait indéfiniment à remettre. Il faut router par type, appeler `MeasurementService.receive(event)` pour les types `commerce.*`, puis `markCaughtUp()` quand le journal est vide. `receive` retourne `ignored` pour un événement d'un autre domaine. `MeasurementService.drain()` montre l'enchaînement mais acquitte aussi les événements qu'il ignore : ne pas le brancher tel quel à côté de la boucle G1.
3. **S20, émetteur.** Écrire `commerce.order.placed` et `commerce.payment.observed` par `appendEvent`, dans la transaction Vendure qui passe la commande ou change l'état du paiement. Déclarer la source dans `sources` (`kind`, `module`, `accountId`). Garder `eventId` et `deduplicationKey` stables à la retransmission. Ne fournir une séquence que si elle est garantie par paiement.
4. **S21, émetteur.** Appeler `collectNavigation` sur la Shop API avec le jeton de canal du marché. Générer `sessionId` et `eventKey` côté site, sans donnée personnelle. Le recueil du consentement et la limitation de débit en amont restent à S21.
5. **Manifeste racine.** Ajouter `"test:s22": "node --test infra/tests/s22/measurement.test.mjs"` et l'inclure dans `test:all`. Ajouter `S22: 'v2'` à `infra/dev/session.mjs` ; d'ici là le test construit lui-même sa session `v2-s22-c`.
6. **Rôles.** Attribuer `ReadMeasurement` et `ManageMeasurement` aux rôles concernés, par canal. `ManageMeasurement` sur un canal n'agit que sur les projections de ce marché.
7. **S22b.** Les vues lisent les cinq requêtes ci-dessus. Changer de marché passe par le canal actif du Dashboard.
8. **S12, contrat du consommateur (proposition).** Permettre à `Consumer.apply` de signaler un refus (retour `false` ou `null`) pour que `receiveEvent` laisse lui-même la réception en `needs_reconciliation` sans avancer le curseur. `MeasurementService.defer` et sa copie de la clé de curseur pourront alors être supprimés. `journal.ts` appartient à S12 : non modifié ici.

Aucun fichier partagé n'est modifié par ce lot. Aucune nouvelle dépendance.

## Fixtures et simulations

- **Émetteur S20.** Les événements de commande et de paiement sont écrits par le test dans le journal de sortie, sous la source `s20-fixture` déclarée `fixture: true`. Chaque fait garde ce marqueur ; `containsFixtures` et `fixtureOrders` le rendent visible dans les lectures. Ces fixtures ne clôturent pas le parcours.
- **Commandes.** Ce sont de vraies commandes et de vrais paiements Vendure, passés par la Shop API avec `dummyPaymentHandler`, ajouté dans la seule configuration de test. Aucun prestataire, aucun encaissement.
- **Horloge.** Le retard et la couverture d'une période close sont obtenus en modifiant `first_seen_at` et `last_seen_at` en base. Le passage naturel du temps n'est pas éprouvé.
- **Site de vente.** Les événements de navigation sont envoyés par le test, pas par un navigateur.
- **Configuration.** `infra/tests/s22/config.cjs` compose le socle, S12 et la mesure, avec un adaptateur S12 qui refuse tout effet. Elle ne remplace pas `vendure-config.ts`.

## Limites

- **Navigation hors `receiveEvent`.** Le journal S12 met en quarantaine tout `source.kind: browser`. La navigation passe donc par une réception propre au module, avec sa déduplication et sa projection dans la même transaction. Les ventes passent par `receiveEvent`. Ce choix est à confirmer en G2.
- **Silence et retard.** Sans signal de vie du site, une nuit sans visite est signalée comme retard de navigation après 60 minutes.
- **Faux trafic.** La collecte publique accepte tout appelant. Seul le plafond par session borne l'abus ; il n'y a pas de limitation de débit globale.
- **Anomalies sans jour.** Une anomalie de vente sans date connue rend toutes les périodes du marché incohérentes jusqu'à sa résolution ou son acquittement.
- **Pas de rattrapage silencieux.** Une commande Vendure sans événement reste absente de la projection et apparaît comme écart. Le rapprochement ne crée aucun fait de lui-même.
- **Refus de l'autorité à la séquence attendue.** Le contrat `Consumer.apply` de S12 ne sait pas refuser : le journal marque `applied` et avance le curseur. Le module corrige donc lui-même, dans la transaction de réception, le statut de `s12_inbox` et de `s12_reception` (`needs_reconciliation`) et ramène le curseur de l'agrégat (`MeasurementService.defer`). Cela écrit dans trois tables de S12 et reprend la formule de clé de curseur de `journal.ts` ; le scénario « en avance, dans l'ordre » échoue si elle diverge. Voir le raccordement 8.
- **Remise acquittée.** Un événement en attente est acquitté dans le journal de sortie comme un trou : il est conservé dans `s12_inbox` et c'est `reconcileMeasurement` qui le rejoue (500 événements en attente au plus par appel et par marché). Rien ne le rejoue automatiquement : il faut lancer le rapprochement, à la main ou par une tâche périodique à décider en G2.
- **Reconstruction.** Elle ne rejoue pas les événements en attente (`gap`, `needs_reconciliation`) : ils relèvent du rapprochement. Elle porte sur le seul marché du canal actif : reconstruire toute la boutique demande un appel par canal, canal par défaut compris pour les commandes sans marché. Elle relit Vendure tel qu'il est au moment du rejeu. Pendant une reconstruction du tunnel, la collecte de navigation de tous les marchés attend la fin de la transaction (verrou de table, sans effet sur les données). Les colonnes de provenance d'un fait (`event_id`, `source_module`) peuvent désigner un autre événement de la même commande ; les chiffres ne changent pas.
- **Annulation et remboursement.** Un paiement réglé puis annulé dans Vendure n'est pas rétrogradé : il ressort comme écart au rapprochement. Remboursements, coûts publicitaires, commissions, marge et ROAS sont hors lot.
- **Volume.** Le rapprochement refuse une période de plus de 5 000 commandes. Aucune purge des réceptions de navigation n'est prévue. Aucun essai de charge.
- **Non testé.** Application de la migration sur une copie de G1, parcours avec la boucle `PlatformPlugin`, vraie source S20, vrai site S21, interface. Aucune validation UI : ce lot n'a pas d'écran.

## Ressources

- Données sous `.data/v2-s22-c/tests-*`, hors Git. Ports prévus libres et utilisés : API 4103, PostgreSQL 5543. Le 5103 n'est réservé que dans la session.
- Tous les processus lancés par les tests sont arrêtés ; aucun service n'écoute sur ces ports après le dernier passage.
- Le worktree n'avait pas de `node_modules`. Deux liens symboliques non versionnés pointent vers ceux du dépôt principal (`node_modules`, `apps/dashboard/node_modules`). Aucune installation n'a été lancée.

---

# S22b : tableaux de bord tunnel et ventes

29 novembre 2026. Seconde moitié de S22 (étape 4 de la fiche). Le marchand consulte un tunnel et des ventes dans l'administration et voit, à côté de chaque chiffre, ce qu'il vaut.

| Champ | Valeur |
|---|---|
| lot | S22b, session C |
| branche | `timon/task/8745c65e-377f-4356-afa2-908ba1e5d69f` (branche de tâche) |
| base_sha | `935f47dfa7a68ca9bd492adb5c49321fa904ea13` (`feat/integration/g2` avec S20a et S22a) |
| commits | `6df480a` (S22b : code, recette, preuves et ce compte rendu), puis le commit de correction de l'itération 2 (filtre de devise par marché) |
| push | Non effectué |
| destination_integration | Intégration G2, par l'intégrateur |
| état | Livré. Validation Responsively en attente ; données de remplacement tant que S20 n'est pas raccordé |

## Réalisé

- **Deux vues** dans la section de navigation « Mesure » : `/measurement/funnel` (Tunnel) et `/measurement/sales` (Ventes). Extension `apps/dashboard/src/extensions/measurement/`, déclarée par `MeasurementPlugin` (`dashboard:`).
- **Filtres** : marché (canal actif du Dashboard, changé depuis la page), période en jours UTC (aujourd'hui, 7 jours, 30 jours ou dates libres), devise. Les filtres sont partagés entre les deux vues le temps de la session du navigateur. Sur le tunnel, le filtre de devise est désactivé avec son motif : le tunnel ne contient aucun montant.
- **Dernière collecte** : chaque source (navigation, commandes et paiements) affiche sa dernière collecte datée et relative, son début de collecte, son retard toléré et ses anomalies ouvertes.
- **Sept états distincts**, chacun avec un libellé, une couleur, une forme et une explication :

  | État | Origine | Rendu du chiffre |
  |---|---|---|
  | Zéro observé | serveur (`zero_observed`) | `0`, badge vert « Zéro observé » |
  | Collecte absente | serveur (`absent`) | tiret « — » et « Aucune valeur », badge en pointillés ; jamais `0` |
  | Retard | serveur (`late`) | valeur et badge orange, dernière collecte datée |
  | Incohérence | serveur (`inconsistent`) | valeur et badge rouge, nombre d'anomalies ouvertes |
  | Période incomplète | serveur (`incomplete`) | valeur et badge orange |
  | Calcul en cours | écran (requête en vol) | aucun chiffre, état « Calcul en cours » |
  | Calcul échoué | écran (erreur du serveur ou du réseau) | aucun chiffre, motif et bouton « Relancer le calcul » |

  Un refus de droits n'est pas présenté comme un calcul échoué : il a son propre message « Accès refusé ».
- **Définition datée** : chaque chiffre est un lien vers la définition de la métrique, dans la version qui l'a produit (`metricVersions` de la lecture), avec sa date d'entrée en vigueur. Le bloc « Définitions des chiffres affichés » détaille déclencheur, population, marché, devise, période, dénominateur, retard et limites. Une version absente du registre est signalée « introuvable ».
- **Pas de somme EUR + USD** : une carte et un tableau par devise. Le canal transversal, réglé en EUR et USD par la recette, montre deux cartes séparées ; aucun total toutes devises n'existe.
- **Fixtures signalées** : un encadré « Données de remplacement » apparaît dès qu'une lecture contient des faits de l'émetteur de remplacement ou qu'une source enregistrée porte `fixture: true` (même quand la collecte est absente). Chaque carte indique combien de commandes en viennent.
- **Refus serveur** : les vues interrogent l'API quel que soit le rôle connu du navigateur ; c'est la réponse `FORBIDDEN` du serveur qui produit l'écran « Accès refusé ». L'entrée de menu est en plus masquée sans `ReadMeasurement`.
- Hors périmètre, rappelé à l'écran : marge, revenu net, remboursements, ROAS, attribution, cohortes.

### Modifications du serveur de mesure

- `metrics.ts` : champ `effectiveFrom` (date d'entrée en vigueur, `2026-11-29` pour la version 1) sur chaque définition.
- `metrics.ts` : neuvième définition `sales.authorized_pending_amount` v1. La lecture `measurementSales` exposait déjà `authorizedPendingMinor` (colonne « autorisé en attente » du jeu de calcul) sans métrique ; le chiffre affiché a désormais une définition. Aucune requête ni table changée.
- `measurement.plugin.ts` : propriété `dashboard` vers l'extension.
- Aucune migration, aucune nouvelle dépendance.

## Critères de réussite S22b

| Critère | Résultat |
|---|---|
| Chiffres affichés = jeu de calcul S22a, pour chaque marché, devise et période du jeu | **Vérifié** dans Chromium, lus dans le DOM et comparés à `jeu-de-calcul.json` : phase 1 (be/EUR 4 commandes, 110,30 € commandés, 48,70 € encaissés, 17,90 € autorisés, 2 réglées ; us/USD 2, 73,60 $, 73,60 $, 0, 2), état final (be/EUR 5, 128,20 €, 128,20 €, 0, 5 ; us/USD inchangé), tunnel be 5/3/1/1 et us 1/0/0/0, taux 4 commandes pour 5 sessions en phase 1 |
| Sept états atteignables et capturés | **Vérifié** : voir les captures ci-dessous. Zéro observé et retard passent par une simulation d'horloge en base, calcul en cours par une réponse retenue 4 s ; calcul échoué par un vrai refus `INVALID_PERIOD` et par une coupure réseau simulée |
| Refus serveur sans la permission de lecture | **Vérifié** : test API (8 opérations, code `FORBIDDEN` pour un membre authentifié du marché belge sans `ReadMeasurement`) et écran : réponse `FORBIDDEN` observée sur le réseau et affichée |
| Écrans à 1440×900, 1024×768, 390×844, 360×800 | **Vérifié dans Chromium** (captures, aucun débordement horizontal). **Validation UI en attente dans Responsively** |

## Captures

Dans [preuves/ui/](preuves/ui/), produites par `verify-ui.mjs` sur le marché belge sauf mention ; rapport : [verify-ui.json](preuves/ui/verify-ui.json).

| Sujet | Fichiers |
|---|---|
| Collecte absente | `etat-absent-ventes-1440.png`, `etat-absent-tunnel-1440.png` |
| Incohérence + période incomplète (phase 1) | `phase1-ventes-be-1440.png`, `phase1-tunnel-be-1440.png` ; période incomplète seule : `phase1-ventes-us-1440.png` |
| Zéro observé | `etat-zero-observe-ventes-1440.png`, `etat-zero-observe-tunnel-1440.png` |
| Retard | `etat-retard-ventes-1440.png`, `etat-retard-tunnel-1440.png` |
| Calcul en cours | `etat-calcul-en-cours-1440.png` |
| Calcul échoué | `etat-calcul-echoue-1440.png` |
| État final, quatre dimensions | `final-sales-be-{1440,1024,390,360}.png` (fenêtre) et `…-page.png` (contenu complet), idem `final-funnel-be-…` |
| Définition datée ouverte | `definition-encaissements-1440.png` |
| Deux devises séparées | `transversal-deux-devises-1440.png` |
| Filtre USD choisi sur us, puis passage à be : cartes EUR du jeu visibles | `filtre-usd-vers-be-1440.png` |
| Refus serveur | `refus-serveur-ventes-1440.png`, `refus-serveur-tunnel-1440.png` |

## Vérifications S22b

| Commande | Résultat |
|---|---|
| `npm run typecheck` | Réussi, serveur et Dashboard : [typecheck-s22b.txt](preuves/typecheck-s22b.txt) |
| `npm run build` | Réussi avec `ECOM_SESSION_FILE` pointant sur une session de test (pas de session `v0-s00-a` dans le worktree) : [build-s22b.txt](preuves/build-s22b.txt). Ce build lit `vendure-config.ts`, où le plugin n'est pas encore inscrit : l'extension n'y est pas incluse |
| `vite build --config infra/tests/s22/vite.config.mts` | Réussi ; le bundle contient l'extension de mesure : [build-dashboard-s22b.txt](preuves/build-dashboard-s22b.txt). Avertissement habituel sur la taille du bundle Vendure |
| `node --test infra/tests/s22/measurement.test.mjs` (`npm run test:s22`) | **18/18**, API 4103 et PostgreSQL 5543, dont le nouveau refus `FORBIDDEN` et la neuvième définition datée : [tests-s22b.tap](preuves/tests-s22b.tap) |
| `S22_PLAYWRIGHT_MODULE=<playwright> node infra/tests/s22/verify-ui.mjs` | **14 contrôles réussis, 33 captures**, aucune erreur de page. API 4103, Dashboard 5103 (serveur Vite), PostgreSQL 5543. Le contrôle ajouté à l'itération 2 échoue sans le correctif (cartes EUR introuvables après le passage à be) : [verify-ui-sans-correctif.txt](preuves/verify-ui-sans-correctif.txt) |

`verify-ui.mjs` demande `npm run build --workspace @ecom/commerce` au préalable et un Playwright déjà installé (ici celui du compte utilisateur, version 1.58.2), qui ne fait pas partie des dépendances du produit. Il lance la recette (`recipe.mjs`), la parcourt dans un Chromium isolé, puis arrête tout ce qu'il a lancé.

Recette manuelle pour Responsively : `node infra/tests/s22/dev.mjs --stage=final --ttl=1800` (ou `--stage=empty`, `--stage=phase1`), puis `http://127.0.0.1:5103/dashboard/measurement/sales`. Les identifiants locaux sont dans le `session.json` indiqué au démarrage ; le lanceur s'arrête seul à l'échéance, sur `SIGTERM` ou `Ctrl+C`.

### Itération 2 : filtre de devise et changement de marché

La revue a montré qu'une devise choisie sur un marché (USD sur us) restait enregistrée au passage à un marché qui ne l'a pas (be) : les cartes EUR disparaissaient, le sélecteur affichait une valeur absente de ses options et l'écran annonçait à tort « Ce marché n'a pas de devise EUR ou USD à mesurer ».

- `index.tsx` : la devise appliquée est celle du filtre seulement si le marché la possède ; sinon toutes les devises du marché sont affichées. Le sélecteur reçoit la devise réellement appliquée (« Chaque devise séparément » dans ce cas). Le choix enregistré n'est pas effacé : il reprend effet en revenant sur un marché qui a cette devise.
- Le message « pas de devise à mesurer » est réservé au cas où le marché n'a vraiment aucune devise mesurée.
- `verify-ui.mjs`, contrôle 5b : USD choisi sur us, passage à be directement puis via le tunnel ; les cartes EUR montrent les chiffres finaux du jeu de calcul, le sélecteur est vide et le message est absent.

## Simulations S22b

- **Émetteur S20** : mêmes fixtures que S22a (`s20-fixture`), sur de vraies commandes Vendure à paiement fictif. L'écran le signale.
- **Horloge** : zéro observé (début de collecte vieilli de trois jours) et retard (dernier signal vieilli de 10 min pour les ventes, 2 h pour la navigation, remise arrêtée) sont obtenus en modifiant `s22_source_state`. Les dates réelles sont rendues ensuite ; le dernier signal de navigation est alors mis à l'heure courante, faute de nouvelle visite.
- **Calcul en cours** : la réponse de `measurementSales` est retenue 4 s par le navigateur de test. **Coupure réseau** : la requête est interrompue par le navigateur de test.
- **Anomalie acquittée** : en état final, la seule anomalie ouverte attendue (plafond de navigation de la session s5) est acquittée par un gestionnaire ; toute autre anomalie fait échouer la recette.
- **Canal transversal** : la recette lui ajoute USD aux devises disponibles pour montrer deux devises côte à côte.
- **Configuration d'introspection** : `infra/tests/s22/config-ui.ts` et `vite.config.mts` inscrivent le plugin pour le seul Dashboard de recette ; ils ne remplacent pas `vendure-config.ts`.

## Raccordements G2 (S22b)

9. **Registre** : l'inscription de `MeasurementPlugin` dans `vendure-config.ts` (raccordement 1) suffit à faire apparaître les vues : le plugin déclare son extension. Rien à ajouter dans la navigation commune : la section « Mesure » (ordre 60, après « Activité ») est déclarée par l'extension. À confirmer par l'intégrateur si la navigation commune doit l'ordonner autrement.
10. **Rôles** : attribuer `ReadMeasurement` aux rôles qui consultent les vues (raccordement 6).
11. **Manifeste racine (proposition)** : `"test:s22:ui": "node infra/tests/s22/verify-ui.mjs"`, hors `test:all` tant que Playwright n'est pas une dépendance du dépôt.
12. **G2** : remplacer les fixtures par la source S20 ; l'encadré « Données de remplacement » disparaît de lui-même quand aucune source enregistrée ne porte `fixture: true` et qu'aucun fait n'en vient.

## Limites S22b

- **Validation UI en attente** : la recette Responsively n'a pas été faite (pas d'accès graphique ni de créneau attribué). Écrans à vérifier : `/dashboard/measurement/sales` et `/dashboard/measurement/funnel`, étapes `empty`, `phase1` et `final`, à 1440×900, 1024×768, 390×844 et 360×800. Les captures Chromium ne la remplacent pas.
- **Jours sans commande** : le tableau par jour ne liste que les jours ayant des commandes projetées ; l'état d'un jour isolé n'est pas calculé par le serveur, seul celui de la période l'est.
- **Champs de date** : rendus par le navigateur ; Chromium affiche ici le format mois/jour/année malgré la langue `fr-BE`.
- **Marché** : le sélecteur change le canal actif de tout le Dashboard, comme le sélecteur natif.
- **Changement de marché pendant un calcul** : aucun chiffre de l'ancien marché n'est conservé ; la vue repasse en « Calcul en cours ».
- **Non testé** : vraie source S20, vrai site S21, inscription au registre `vendure-config.ts`, appareils physiques, lecteur d'écran.

## Ressources S22b

API 4103, Dashboard 5103 et PostgreSQL 5543 libres et utilisés par les passages de recette ; données sous `.data/v2-s22-c/tests-*`, hors Git. Tous les processus lancés (PostgreSQL, API, remise, Vite, Chromium) sont arrêtés ; aucun service n'écoute sur ces ports après le dernier passage. Les liens symboliques non versionnés `node_modules` et `apps/dashboard/node_modules` pointent vers le dépôt principal ; aucune installation lancée.
