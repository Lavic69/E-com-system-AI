# Résultat G2

29 novembre 2026. S20, S21 (jalons 1 à 4) et S22 sont réunis dans la configuration locale commune. Un acheteur parcourt la boutique publiée, paie avec le simulateur, et le marchand retrouve la commande, son paiement et les mesures dans l'administration. Le parcours tourne contre l'API Vendure, le worker, PostgreSQL et le storefront réels.

Le prestataire de paiement et le transport email sont des simulateurs locaux : **Non testé avec le fournisseur**. La recette Responsively n'a pas été faite : **Validation UI en attente**. Rien n'est poussé, fusionné ni déployé.

| Traçabilité | Valeur |
|---|---|
| branche | `timon/task/62ff02db-cd7f-4aeb-8474-1aca017f1b7a` |
| base_sha | `eff93d7b49fc29e7ad1f9592856d867a83d55335` (`feat/integration/g2` : S20a, S20b, S21 jalons 1 à 4, S22a, S22b). Base de vague : `f861ebe`, fusion de la PR #1 |
| commits | `f94a76fa2bc8345ce11d2841e1e74be2f57e0737` (raccordements, storefront, recettes G2), puis le commit de cette livraison et de ses preuves |
| push | Non effectué |
| destination_integration | `feat/integration/g2`, puis `main` après validation de Victor |
| état | Livré, parcours commun vérifié. « Intégré et vérifié » attend la validation de Victor et la recette Responsively |

## Résultat

- **Composition.** `vendure-config.ts` compose G1 puis le checkout, la publication et la mesure. Le Dashboard construit contient les sept extensions. `g1-config.ts` garde la composition G1.
- **Migrations.** Dix migrations dans l'ordre des horodatages. Appliquées sur une copie froide d'une base G1 remplie : schéma exact, produit, prix, stock, média, page, versions, dossier d'action et rôles conservés.
- **Journal.** Le worker aiguille le journal de sortie par domaine. Une vente confirmée par le checkout devient les deux événements que lit la mesure. Les fixtures S22 ne sont plus dans la configuration : la seule source de ventes est le checkout.
- **Storefront.** La boutique publiée propose l'achat : panier, livraison, devis serveur et réservation de stock S20, paiement, confirmation. Elle envoie quatre étapes de navigation à la mesure. Aucun script dans le navigateur.
- **Lanceur.** `npm run dev` démarre aussi le storefront. Les sessions connaissent les missions de V2 et portent les secrets d'aperçu et de webhook.

Les [décisions](DECISIONS.md) détaillent ces choix et tranchent les points laissés ouverts par les lots.

## Critères de réussite

| Critère | Résultat | Preuve |
|---|---|---|
| `npm run test:all`, code 0, G1 compris | **Réussi**, 331 s | `preuves/test-all.txt` |
| Achat depuis le storefront publié, payé au simulateur ; commande et paiement dans l'administration | **Réussi.** Commande `PaymentSettled`, un paiement `Settled` du montant affiché à l'acheteur, lue par l'API d'administration, par l'écran Paiements et par un gestionnaire limité au marché | `preuves/integration.json`, cas 6 et 7 ; `preuves/ui/` |
| Projections de ventes et de tunnel : une seule fois, en accord avec la commande | **Réussi.** Ventes 1 commande, montant commandé = montant encaissé = total de la commande ; tunnel 1 session, 1 vue produit, 1 ajout, 1 début de commande, 1 commande ; rapprochement avec Vendure sans écart | cas 7 |
| Un seul message de confirmation | **Réussi.** Une ligne `checkout_notification`, un message chez le récepteur, un événement `checkout.confirmation.sent` par commande | cas 7, 9 et 11 |
| Même parcours sur les deux marchés, sans mélange de devises ni de cache | **Réussi.** Belgique 21,66 € et États-Unis 24,50 $, égaux au calcul à la main. Une devise par marché dans les ventes. Le panier belge n'existe pas aux États-Unis. Partitions et clés de cache distinctes, aucun rendu public ne porte de donnée d'acheteur | cas 8 |
| Redémarrage API, PostgreSQL et worker au milieu du parcours : aucun doublon | **Réussi.** Arrêt complet entre la réservation et le paiement, puis arrêt brutal de l'API et du worker pendant un paiement en attente, webhook remis deux fois, journal entier remis une seconde fois : une commande, un paiement, un message, un effet chez le prestataire, six doublons reçus par la mesure | cas 9 |
| Retour arrière de publication après l'achat | **Réussi.** 21 tables (commandes, paiements, stocks, tentatives, messages, faits de mesure, contenu) identiques ligne à ligne, lectures de ventes et de tunnel identiques ; la boutique sert de nouveau la première version | cas 10 |
| Montée de version depuis une copie G1 | **Réussi.** Voir « Migrations » | cas 1 à 3 |

Montants de la recette, calculés à la main puis lus à l'écran, dans la commande, dans le paiement et dans la mesure : Belgique 1 290 + 21 % = 1 561, livraison 500 + 21 % = 605, total 2 166 centimes ; États-Unis 1 590 + 7 % = 1 701, livraison 700 + 7 % = 749, total 2 450 cents.

## Les onze cas de `npm run test:g2`

1. Base G1 : cinq migrations, produit importé, page versionnée, action S12 appliquée.
2. Montée de version sur une copie froide : dix migrations ordonnées, aucune requête de schéma restante, données G1 conservées.
3. Régressions G1 sur la base migrée : action rejouée sans second effet, aperçu de contenu, journal remis par le worker G2, cible commerciale toujours refusée, ventes à zéro observé.
4. Marchés vendeurs : pays, zones, taxes, livraison, moyen de paiement du prestataire, stock, rôle de gestion par marché.
5. Publication des deux marchés : la page écrite en G1 par l'action approuvée devient une page de boutique où l'on peut acheter.
6. Refus avant tout achat : pays hors marché, commande modifiée puis vidée (retenue libérée), paiement refusé, formulaire venu d'une autre origine ; puis paiement accepté.
7. Belgique : administration, mesures, message.
8. États-Unis : même parcours en dollars, isolation des marchés et du cache.
9. Redémarrages et arrêt brutal, webhook répété, journal rejoué.
10. Retour arrière de publication.
11. Bilan : trois ventes, trois commandes, trois paiements, trois événements de chaque type, trois messages ; stock alloué égal aux retenues confirmées ; journal vide, aucune anomalie, aucune réception en attente.

Deux contre-épreuves montrent que le scénario échoue quand le raccordement est faussé : pont non déterministe (échec au rejeu) et pont désactivé (échec dès la première vente). Voir `preuves/contre-epreuves.txt`.

## Vérifications

Exécutées le 29 novembre 2026 sur le code du commit `f94a76f`, Node 24.14.0, PostgreSQL embarqué, Vendure 3.8.0.

| Commande | Résultat | Preuve |
|---|---|---|
| `npm run typecheck` | Réussi : serveur, Dashboard, storefront | `preuves/typecheck.txt` |
| `ECOM_SESSION_FILE="$PWD/.data/v2-g2-a/session.json" npm run build` | Réussi ; avertissement hérité sur la taille du bundle. Sans cette variable, le build du Dashboard cherche la session `v0-s00-a`, absente d'un worktree neuf | `preuves/build.txt` |
| `npm run test:all` | **Code 0** | `preuves/test-all.txt` |
| `npm run test:g2` | **11/11** | `preuves/integration.json` |
| Socle (`npm test`) sur la composition G2 | 16/16, et 9 tests du lanceur et des sessions | `preuves/socle/integration.json` |
| Contrats | 81/81 | `preuves/test-all.txt` |
| S10, S11, S12 | 23/23, 19/19, 17/17 | `preuves/lots/`, `preuves/test-all.txt` |
| G1 rejoué sur la composition G2 | **15/15**, avec les dix migrations | `preuves/g1/integration.json` |
| S20 | 33/33 | `preuves/lots/s20-*.json` |
| S21 | 18/18 puis 13/13 | `preuves/lots/s21-*.json` |
| S22 | 18/18 | `preuves/test-all.txt` |
| Storefront | 23/23, dont 3 nouveaux sur le raccordement de l'achat | `preuves/test-all.txt` |
| `PLAYWRIGHT_MODULE=… node infra/tests/g2/browser.mjs` | **Réussi**, 37 captures, aucun débordement horizontal, aucune erreur de page | `preuves/ui/browser.json`, `preuves/ui/*.png` |

La recette navigateur passe quatre commandes dans un Chromium isolé, une par dimension (1440×900, 1024×768, 390×844, 360×800), sur les deux marchés, dont un paiement refusé puis repris. Elle ouvre ensuite l'administration aux quatre dimensions : les chiffres de l'écran Ventes égalent ceux de l'API, eux-mêmes rapprochés des commandes ; l'écran Paiements montre la commande passée dans le navigateur, payée, message remis. Playwright vient du cache npx local et ne fait pas partie des dépendances du dépôt : cette recette n'est pas dans `test:all`.

Les recettes des lots réécrivent leurs preuves suivies à chaque exécution. Elles ont été remises à leur état versionné ; les rapports de cette exécution sont copiés dans `preuves/lots/`, `preuves/g1/` et `preuves/socle/`.

## Raccordements appliqués

| Demande | Traitement |
|---|---|
| S20 1, S22 2 : remise du journal | Aiguillage par domaine dans `PlatformPlugin`, pont `sales-bridge.ts` |
| S20 2, 3, 4 : registre, migrations, webhook | `CheckoutPlugin` au registre ; route `POST /checkout/payment-webhook` active ; secret dans la session |
| S20 5, 8 : moyens de paiement, marchés | Posés par la recette G2 par l'API d'administration ; réglage d'installation, pas de code |
| S20 6, S22 9 : Dashboard | Extensions découvertes par le build commun |
| S20 9, S21 12 et 18 : storefront et checkout | Parcours d'achat `purchase.ts` ; `src/checkout.ts`, jamais appelé, est retiré |
| S20 10, S22 3 : émetteur de ventes | Source `checkout` déclarée à la mesure ; fixtures S22 absentes de la configuration |
| S21 1 : workspace et scripts | `apps/storefront` dans les workspaces, verrou régénéré hors ligne |
| S21 2, 9, 16 : composition | `PublicationPlugin` après `ContentPlugin`, avec `OperationsPlugin` |
| S21 3 : secret et session | `storefrontPreviewSecret`, `storefrontPort`, missions V2 |
| S21 4 : lanceur | `npm run dev` démarre le storefront |
| S21 8, 14, S22 1 : migrations | Dossiers ajoutés ; ordre global vérifié |
| S22 4 : navigation | Envoyée par le serveur du storefront |
| S22 5 : manifeste et missions | Fait |

Non appliqués, par décision : S21 5, 10 et 17 (propositions sur S11, non bloquantes), S21 7 (Next.js), S21 15 (contrat `Publication`), S21 19 et S22 11 (commandes de recette graphique, qui demandent Playwright), S22 8 (contrat du consommateur S12), S20 7 et S21 3 pour le lanceur des lots (les recettes des lots gardent leurs sessions). Les rôles (S21 16, S22 6 et 10) s'attribuent dans l'administration.

## Ce qui reste simulé

- **Prestataire de paiement.** Simulateur local de S20 (`infra/tests/s20/provider.mjs`). Aucun compte sandbox, aucun secret fournisseur, aucun débit. L'étape de paiement du storefront n'existe que pour ce simulateur.
- **Transport email.** Récepteur local de S12. Aucun message ne part vers une boîte réelle.
- **Édition par conversation et édition de code** (S21d, S21e). Non intégrées : en cours sur leurs branches au moment de G2. Leur modèle et leur bac à sable seront décrits par leurs livraisons.
- **Protection d'expérience S51.** Simulée dans la seule recette S21 ; la configuration commune garde l'implémentation S11 qui accepte tout.
- **Horloge de la mesure.** Retard et période close ne sont pas rejoués en G2 ; ils restent couverts par la recette S22, en vieillissant des dates.

Les tables `s20_fixture_*` et `s12_fixture_mail` de la base de recette sont celles de ces deux simulateurs. Aucune migration ne les crée.

## Défauts et écarts constatés dans les lots

Aucun code métier de lot n'a été réécrit. Signalés à `dev.lead` :

1. **Vocabulaire d'événements divergent entre S20 et S22.** S20 émet `checkout.order.confirmed` ; S22 attend `commerce.order.placed` et `commerce.payment.observed`. Scénario : avec les deux plugins inscrits et la boucle G1, une vente payée n'apparaît jamais dans les ventes. Traité par le pont de G2 ; à unifier dans un des deux lots si le pont ne doit pas durer.
2. **Preuves suivies réécrites par les recettes.** `npm run test:all` laisse l'arbre de travail modifié (S10, S11, S20, S21). Proposition : un dossier de sortie paramétrable, comme pour le socle et G1.
3. **Arrêt du lanceur de démonstration S20, non vérifié ici.** `embedded-postgres` termine le processus sur un signal avant la fin d'un arrêt asynchrone. Constaté et corrigé dans `infra/tests/g2/dev.mjs` ; c'est la cause probable des processus restés actifs que décrit la livraison S20.
4. **Rejeu des événements de mesure en attente.** Rien ne relance `reconcileMeasurement` (limite connue de S22). Sans effet dans le parcours G2.

## Limites

- **Validation UI en attente** dans Responsively : voir [RECETTE_RESPONSIVELY.md](RECETTE_RESPONSIVELY.md). Safari, appareils réels, lecteur d'écran et audit d'accessibilité non couverts.
- **Parcours d'achat minimal.** Acheteur invité, une unité par ajout, premier mode de livraison éligible, premier moyen de paiement éligible, liste de pays globale. Pas de compte client, de code promotionnel ni de choix de quantité.
- **Adresse réservée.** Avec l'achat activé, une page publiée dont l'adresse serait `commande` est masquée par le parcours.
- **Consentement.** La mesure de navigation pose un cookie propre au site sans recueil de consentement. À traiter avant toute mise en ligne. Aucune limitation de débit en amont de la collecte.
- **Coût par page.** Une page publiée mesurée attend la réponse de la collecte : un appel de plus à l'API par page.
- **Délai de la mesure.** Les ventes apparaissent après le passage du worker, environ une seconde. Sans worker, elles n'apparaissent pas.
- **Confirmation.** Le message part au passage périodique de l'API (30 s), ou à la demande depuis l'écran Paiements.
- **Un seul processus par rôle.** Deux API ou deux workers en parallèle n'ont pas été éprouvés.
- **Montée de version.** La base G1 de l'essai est fabriquée par la composition G1 de ce même code, pas par le binaire d'origine. La base de démonstration G1 du checkout principal n'a pas été touchée.
- **Marchés.** Les réglages qui rendent un canal vendeur ne sont pas créés par `npm run dev`.
- **Cookies sans attribut `Secure`.** Le storefront n'écoute qu'en HTTP sur `127.0.0.1`.
- **Navigation de l'administration.** Sections dans l'ordre déclaré par les lots, libellés natifs en anglais.
- **Branches parallèles.** S21d et S21e partent de la même base et touchent le storefront : leur fusion après G2 demandera de réconcilier `server.ts`, le thème (passé en 1.3.0) et `src/checkout.ts`, retiré ici.

## Fiches V3 à préparer

Les trois fiches restent à détailler depuis cet état, sans lancer la vague :

| Fiche | Entrées apportées par G2 |
|---|---|
| S30 Livraison, retours et remboursements | Commandes `PaymentSettled` avec retenue confirmée ; incidents de paiement sans issue automatique (S20) ; la mesure ne rétrograde pas un paiement remboursé (S22) ; notifications par le transport S12 |
| S31 Audit SEO et sources de données | Boutique publiée par artefact, adresses `/<marché>/<langue>/…`, cache partitionné ; événements `site.published` et `site.rolled_back` sans consommateur |
| S32 Marque, campagnes et images | Médias et thème versionnés de S21 ; collecte de navigation sans consentement ni segmentation |

À arbitrer avant ou pendant V3 : essai du prestataire réel en sandbox, vocabulaire d'événements de vente, refus dans le contrat du consommateur S12, rejeu périodique de la mesure, consentement, Next.js, regroupement S01 de la navigation, fusion de S21d et S21e.

## Rejouer

```sh
npm run build --workspace @ecom/commerce
npm run test:g2
npm run test:all
npm run demo:g2
```

`test:g2` laisse une copie froide de sa base ; `demo:g2` la restaure dans `.data/v2-g2-a/` au premier lancement et annonce les adresses. Les identifiants restent dans le fichier de session local.

## Ressources

`.data/v2-g2-a/` (API 4101, administration 5101, storefront 3101, PostgreSQL 5541) a servi au build, à la démonstration et à la recette navigateur ; les simulateurs ont pris deux ports libres. Les recettes automatisées ont utilisé des ports libres sous `.data/g2-verify-*`. Tous les processus lancés sont arrêtés et les ports vérifiés libres. Aucun processus d'une autre session n'a été arrêté. La base de démonstration est conservée, arrêtée.

Le worktree n'avait pas de `node_modules` : deux liens symboliques non versionnés pointent vers ceux du dépôt principal. Aucune installation n'a été lancée.
