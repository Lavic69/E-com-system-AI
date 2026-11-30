# Résultat G2

29 novembre 2026, mis à jour le 30 novembre 2026 après la fusion de S21d et S21e. S20, S21 (jalons 1 à 6) et S22 sont réunis dans la configuration locale commune. Un acheteur parcourt la boutique publiée, paie avec le simulateur, et le marchand retrouve la commande, son paiement et les mesures dans l'administration. Le parcours tourne contre l'API Vendure, le worker, PostgreSQL et le storefront réels.

Le prestataire de paiement et le transport email sont des simulateurs locaux : **Non testé avec le fournisseur**. La recette Responsively n'a pas été faite : **Validation UI en attente**. Rien n'est poussé, fusionné ni déployé.

| Traçabilité | Valeur |
|---|---|
| tête vérifiée | `67a5400cabbe3b1a50fe69d0bb4a58d4a72fab8a` (`feat/integration/g2`). Typecheck, build, `test:all` et recette navigateur rejoués sur cette tête le 30 novembre 2026 |
| fusion S21d | `0bee0a00f133b4a2639f8f747e8d6375d03df367` (branche du lot : `6ef006311b085b5fe08916ddbf84e692405a73e5`, édition par conversation) |
| fusion S21e | `094f91ce8cafa63d1f84e3c2c08f9ca1a827b617` (branche du lot : `544819958aa3a75d05d3ba64296123e3c9974c5f`, puis `f0a277160dc74eaf211bf5c00200cf40cf72ae8e`, code libre désactivé dans l'application) |
| fusion G2 | `e2b5e6e0e75ea92d1360f69987e85aebe9909757`, après S21d et S21e ; conflits résolus dans `apps/storefront/src/published.ts` et `server.ts` |
| commits de l'intégrateur | `f94a76fa2bc8345ce11d2841e1e74be2f57e0737` (raccordements, storefront, recettes G2), `ef946726fc986b299350124f9c065c68533fefab` (première livraison), `67a5400cabbe3b1a50fe69d0bb4a58d4a72fab8a` (raccordement après fusion : les recettes du socle, de G1 et de G2 attendent les douze migrations) |
| base de départ de G2 | `eff93d7b49fc29e7ad1f9592856d867a83d55335` (S20a, S20b, S21 jalons 1 à 4, S22a, S22b). Base de vague : `f861ebe`, fusion de la PR #1 |
| mise à jour de la livraison | branche `timon/task/5acf4429-0d82-4dfe-8ac8-d72ca8fd8286`, partie de `67a5400`, un commit documentaire limité à `docs/livraisons/G2/` |
| push | Non effectué |
| destination_integration | `feat/integration/g2`, puis `main` après validation de Victor |
| état | Livré, parcours commun vérifié sur la tête actuelle. « Intégré et vérifié » attend la validation de Victor et la recette Responsively |

## Résultat

- **Composition.** `vendure-config.ts` compose G1 puis le checkout, la publication et la mesure. Le Dashboard construit contient les sept extensions, dont les écrans « Modifier par conversation » et « Code du thème » de S21d et S21e. `g1-config.ts` garde la composition G1.
- **Migrations.** Douze migrations dans l'ordre des horodatages. Appliquées sur une copie froide d'une base G1 remplie : schéma exact, produit, prix, stock, média, page, versions, dossier d'action et rôles conservés.
- **Journal.** Le worker aiguille le journal de sortie par domaine. Une vente confirmée par le checkout devient les deux événements que lit la mesure. Les fixtures S22 ne sont plus dans la configuration : la seule source de ventes est le checkout.
- **Storefront.** La boutique publiée propose l'achat : panier, livraison, devis serveur et réservation de stock S20, paiement, confirmation. Elle envoie quatre étapes de navigation à la mesure. Aucun script dans le navigateur.
- **Lanceur.** `npm run dev` démarre aussi le storefront. Les sessions connaissent les missions de V2 et portent les secrets d'aperçu et de webhook.
- **S21d et S21e dans la composition commune.** Leurs tables, leurs résolveurs et leurs écrans sont présents. Ce qui est réellement actif : rien de plus que la consultation et la proposition. `PublicationPlugin.init` ne reçoit aucun `editProvider` : l'écran « Modifier par conversation » affiche « Demandes indisponibles » à la place du champ de demande, et l'API refuse toute demande avant appel (`edit-provider.ts`, état `missing`). `ThemeCodeService.builder` reste nul : le code libre est désactivé, seules la création et la consultation de propositions fonctionnent, construction, aperçu, approbation et publication répondent `THEME_CODE_DISABLED`. Le jalon 6 n'est pas clos : son critère (isolation système éprouvée) n'est pas atteint, voir la livraison S21.

Les [décisions](DECISIONS.md) détaillent ces choix et tranchent les points laissés ouverts par les lots.

## Critères de réussite

| Critère | Résultat | Preuve |
|---|---|---|
| `npm run test:all`, code 0, G1 compris | **Réussi**, 332 s, sur `67a5400` | `preuves/test-all.txt` |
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
2. Montée de version sur une copie froide : douze migrations ordonnées, aucune requête de schéma restante, données G1 conservées.
3. Régressions G1 sur la base migrée : action rejouée sans second effet, aperçu de contenu, journal remis par le worker G2, cible commerciale toujours refusée, ventes à zéro observé.
4. Marchés vendeurs : pays, zones, taxes, livraison, moyen de paiement du prestataire, stock, rôle de gestion par marché.
5. Publication des deux marchés : la page écrite en G1 par l'action approuvée devient une page de boutique où l'on peut acheter.
6. Refus avant tout achat : pays hors marché, commande modifiée puis vidée (retenue libérée), paiement refusé, formulaire venu d'une autre origine ; puis paiement accepté.
7. Belgique : administration, mesures, message.
8. États-Unis : même parcours en dollars, isolation des marchés et du cache.
9. Redémarrages et arrêt brutal, webhook répété, journal rejoué.
10. Retour arrière de publication.
11. Bilan : trois ventes, trois commandes, trois paiements, trois événements de chaque type, trois messages ; stock alloué égal aux retenues confirmées ; journal vide, aucune anomalie, aucune réception en attente.

Deux contre-épreuves montrent que le scénario échoue quand le raccordement est faussé : pont non déterministe (échec au rejeu) et pont désactivé (échec dès la première vente). Voir `preuves/contre-epreuves.txt`. Elles datent de la première livraison (`f94a76f`) et n'ont pas été rejouées sur `67a5400`.

## Vérifications

Exécutées le 30 novembre 2026 sur la tête `67a5400` de `feat/integration/g2`, Node 24.14.0, PostgreSQL embarqué, Vendure 3.8.0.

| Commande | Résultat | Preuve |
|---|---|---|
| `npm run typecheck` | Réussi : serveur, Dashboard, storefront | `preuves/typecheck.txt` |
| `ECOM_SESSION_FILE="$PWD/.data/v2-g2-a/session.json" npm run build` | Réussi ; sept plugins, sept extensions ; avertissement hérité sur la taille du bundle. Sans cette variable, le build du Dashboard cherche la session `v0-s00-a`, absente d'un worktree neuf | `preuves/build.txt` |
| `npm run test:all` | **Code 0**, 332 s | `preuves/test-all.txt` |
| `npm run test:g2` | **11/11** | `preuves/integration.json` |
| Socle (`npm test`) sur la composition G2 | **16/16**, et 9/9 tests du lanceur et des sessions | `preuves/socle/integration.json` |
| Contrats | **81/81** | `preuves/test-all.txt` |
| S10, S11, S12 | **23/23**, **19/19**, **17/17** | `preuves/lots/s10-*.json`, `preuves/lots/s11-*.json`, `preuves/test-all.txt` |
| G1 rejoué sur la composition G2 | **15/15**, avec les douze migrations | `preuves/g1/integration.json` |
| S20 | **33/33** | `preuves/lots/s20-*.json` |
| S21 : jalons 1-2, publication, conversation (S21d), code de thème (S21e) | **18/18**, **13/13**, **14/14**, **16/16** | `preuves/lots/s21-integration.json`, `s21-publication.json`, `s21-conversation.json`, `s21-theme-code.json` |
| S22 | **18/18** | `preuves/test-all.txt` |
| Storefront | **24/24** : 21 tests des lots S21, dont ceux de S21e, et 3 sur le raccordement de l'achat | `preuves/test-all.txt` |
| `PLAYWRIGHT_MODULE=… node infra/tests/g2/browser.mjs` | **Réussi**, 52 s, 37 captures, quatre achats, débordement horizontal nul, aucune erreur de page, ports libérés | `preuves/ui/browser.json`, `preuves/ui/*.png` |

La recette navigateur passe quatre commandes dans un Chromium isolé, une par dimension (1440×900, 1024×768, 390×844, 360×800), sur les deux marchés, dont un paiement refusé puis repris. Elle ouvre ensuite l'administration aux quatre dimensions : les chiffres de l'écran Ventes égalent ceux de l'API, eux-mêmes rapprochés des commandes ; l'écran Paiements montre la commande passée dans le navigateur, payée, message remis. Elle ne visite pas les écrans de S21d et S21e : seule leur présence dans la navigation est visible sur les captures de l'administration. Playwright 1.58.2 vient du cache npx local et ne fait pas partie des dépendances du dépôt : cette recette n'est pas dans `test:all`.

`test:all` réécrit 19 fichiers suivis : les rapports de S00, G1, G2, S10, S11, les deux de S20, et douze de S21 (`integration.json`, `publication.json`, `conversation.json`, `theme-code.json`, huit artefacts). Hors de `docs/livraisons/G2/`, ils ont été remis à leur état versionné ; les rapports de cette exécution sont copiés dans `preuves/lots/`, `preuves/g1/` et `preuves/socle/`.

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
| S21d, S21e : migrations et recettes | Fusionnés après G2 ; `67a5400` fait attendre les douze migrations aux recettes du socle, de G1 et de G2 |
| S22 4 : navigation | Envoyée par le serveur du storefront |
| S22 5 : manifeste et missions | Fait |

Non appliqués, par décision : S21 5, 10 et 17 (propositions sur S11, non bloquantes), S21 7 (Next.js), S21 15 (contrat `Publication`), S21 19 et S22 11 (commandes de recette graphique, qui demandent Playwright), S22 8 (contrat du consommateur S12), S20 7 et S21 3 pour le lanceur des lots (les recettes des lots gardent leurs sessions). Les rôles (S21 16, S22 6 et 10) s'attribuent dans l'administration. Aucun fournisseur d'édition ni constructeur de code de thème n'est branché dans la composition commune (voir « Résultat »).

## Ce qui reste simulé ou désactivé

- **Prestataire de paiement.** Simulateur local de S20 (`infra/tests/s20/provider.mjs`). Aucun compte sandbox, aucun secret fournisseur, aucun débit. L'étape de paiement du storefront n'existe que pour ce simulateur.
- **Transport email.** Récepteur local de S12. Aucun message ne part vers une boîte réelle.
- **Édition par conversation (S21d).** Intégrée, sans fournisseur dans la composition commune : demande refusée avant tout appel. Le fournisseur déterministe de S21d n'existe que dans sa recette (`infra/tests/s21/conversation.mjs`, 14/14).
- **Édition de code de thème (S21e).** Intégrée, code libre désactivé : constructeur nul dans l'application. Le circuit complet (bac à sable Deno, aperçu, approbation, publication) n'est prouvé qu'en recette (`theme-code.mjs`, 16/16). Jalon 6 non clos.
- **Protection d'expérience S51.** Simulée dans la seule recette S21 ; la configuration commune garde l'implémentation S11 qui accepte tout.
- **Horloge de la mesure.** Retard et période close ne sont pas rejoués en G2 ; ils restent couverts par la recette S22, en vieillissant des dates.

Les tables `s20_fixture_*` et `s12_fixture_mail` de la base de recette sont celles de ces deux simulateurs. Aucune migration ne les crée.

## Défauts et écarts constatés dans les lots

Aucun code métier de lot n'a été réécrit. Signalés à `dev.lead` :

1. **Vocabulaire d'événements divergent entre S20 et S22.** S20 émet `checkout.order.confirmed` ; S22 attend `commerce.order.placed` et `commerce.payment.observed`. Scénario : avec les deux plugins inscrits et la boucle G1, une vente payée n'apparaît jamais dans les ventes. Traité par le pont de G2 ; à unifier dans un des deux lots si le pont ne doit pas durer.
2. **Preuves suivies réécrites par les recettes.** Voir « Reports V3 », point 1.
3. **Arrêt du lanceur de démonstration S20, non vérifié ici.** `embedded-postgres` termine le processus sur un signal avant la fin d'un arrêt asynchrone. Constaté et corrigé dans `infra/tests/g2/dev.mjs` ; c'est la cause probable des processus restés actifs que décrit la livraison S20.
4. **Rejeu des événements de mesure en attente.** Rien ne relance `reconcileMeasurement` (limite connue de S22). Sans effet dans le parcours G2.

## Reports V3

Points de la contre-revue d'ensemble de `feat/integration/g2` (tête `67a5400`), sans effet sur le parcours démontré, reportés à V3. Lignes relevées sur `67a5400`.

| # | Point | Fichier et ligne | Scénario |
|---|---|---|---|
| 1 | Preuves suivies réécrites par les recettes | `infra/tests/s10/verify.mjs:13`, `infra/tests/s11/verify.mjs:9`, `infra/tests/s20/checkout.test.mjs:402`, `infra/tests/s20/payment.test.mjs:483`, `infra/tests/s21/verify.mjs:10`, `publication.mjs:14`, `conversation.mjs:13`, `theme-code.mjs:23`, `infra/tests/g2/verify.mjs:17` ; chemins par défaut de `infra/dev/verify.mjs:15` et `infra/tests/g1/verify.mjs:16` | `npm run test:all` laisse 19 fichiers suivis modifiés (constaté le 30 novembre). Une recette lancée avant un commit mêle ses rapports au diff, et un rapport de lot est remplacé par une exécution sur une autre composition. Proposition : un dossier de sortie paramétrable partout, comme pour le socle et G1 |
| 2 | Écritures directes de S22 dans les tables du journal S12 | `apps/commerce/src/plugins/measurement/measurement.service.ts:231` (`s12_inbox`), `:237` (`s12_reception`), `:249` (`s12_cursor`) | `MeasurementService.defer` réécrit le statut et recule le curseur d'agrégat en recopiant la formule de clé de `journal.ts`. Si S12 change cette formule ou ses statuts, le report échoue (`S22_CURSOR_NOT_REWOUND`) ou recule le mauvais curseur. À remplacer par un refus dans le contrat du consommateur S12 (raccordement S22 8) |
| 3 | Cookie de mesure non renvoyé dans `/commande` | `apps/storefront/src/server.ts:170` à `:172` (comparer avec `:186`) | Le parcours d'achat calcule la session de mesure mais ne renvoie pas `set-cookie` : la durée de 30 minutes n'est pas prolongée pendant la commande. Un acheteur qui passe plus de 30 minutes entre la dernière page produit et la commande, ou qui arrive directement sur `/commande`, obtient un nouvel identifiant à chaque requête : ajout et début de commande comptés dans des sessions distinctes, tunnel faussé |
| 4 | Retour arrière sans contrôle du thème ni du code de thème | `apps/commerce/src/plugins/publication/release.service.ts:467` à `:480` | Le retour arrière vérifie révision, bail et pages protégées, puis bascule avec `selectionVerified: false`. Rien ne vérifie que le storefront sait encore servir le thème de l'artefact visé, ni que le code de thème qu'il porte est toujours approuvé : un artefact construit avec un code retiré depuis peut revenir en ligne |
| 5 | Entrées de site sans étape de sélection | `apps/commerce/src/plugins/publication/release.service.ts:148` | Navigation, thème, articles et médias entrent dans le prochain artefact à leur dernière version validée ; les pages S11, elles, passent par une sélection. Valider une version de navigation pour la relire la rend publiable par la prochaine construction, quelle que soit la personne qui publie |
| 6 | `collectNavigation` publique sans limitation de débit | `apps/commerce/src/plugins/measurement/measurement.plugin.ts:61` à `:65`, `measurement.service.ts:114` à `:120` | Mutation ouverte (`Permission.Public`). Le seul plafond est de 200 étapes par session et par jour ; l'identifiant de session est choisi par l'appelant. Un robot qui change d'identifiant à chaque appel gonfle sessions et tunnel et fait grossir `s22_nav_hit` sans limite |

## Avant toute mise en ligne

À traiter avant d'exposer la boutique à de vrais visiteurs ; rien de cela n'est fait en G2 :

- **Cookie de mesure `sfm`** (`apps/storefront/src/server.ts:147`) : informer le visiteur et recueillir son consentement, ou justifier une exemption (mesure d'audience strictement limitée, statistiques anonymes, sans recoupement ni transmission). La décision revient à Victor.
- **Moyen d'opposition** visible dans la boutique. Aujourd'hui, seul l'en-tête `Sec-GPC: 1` exclut un navigateur.
- **Durée de conservation** des données de navigation (`s22_nav_hit`, `s22_funnel_unit`) : aucune n'est fixée, aucune purge n'existe. Le cookie vit 30 minutes.
- **Attribut `Secure`** sur `sfm`, sur les cookies d'achat et d'aperçu : le storefront n'écoute qu'en HTTP sur `127.0.0.1`. Il faut HTTPS, puis l'attribut.
- **Limitation de débit et filtrage des robots** en amont de `collectNavigation` (« Reports V3 », point 6) et des formulaires d'achat.

## Limites

- **Validation UI en attente** dans Responsively : voir [RECETTE_RESPONSIVELY.md](RECETTE_RESPONSIVELY.md). Safari, appareils réels, lecteur d'écran et audit d'accessibilité non couverts.
- **Écrans S21d et S21e** : non visités par la recette navigateur G2 dans la composition commune. Leurs captures Chromium sont celles des branches des lots (`docs/livraisons/S21/preuves/ui-s21d/`, `ui-s21e/`).
- **Parcours d'achat minimal.** Acheteur invité, une unité par ajout, premier mode de livraison éligible, premier moyen de paiement éligible, liste de pays globale. Pas de compte client, de code promotionnel ni de choix de quantité.
- **Adresse réservée.** Avec l'achat activé, une page publiée dont l'adresse serait `commande` est masquée par le parcours.
- **Consentement et cookies.** Voir « Avant toute mise en ligne ».
- **Coût par page.** Une page publiée mesurée attend la réponse de la collecte : un appel de plus à l'API par page.
- **Délai de la mesure.** Les ventes apparaissent après le passage du worker, environ une seconde. Sans worker, elles n'apparaissent pas.
- **Confirmation.** Le message part au passage périodique de l'API (30 s), ou à la demande depuis l'écran Paiements.
- **Un seul processus par rôle.** Deux API ou deux workers en parallèle n'ont pas été éprouvés.
- **Montée de version.** La base G1 de l'essai est fabriquée par la composition G1 de ce même code, pas par le binaire d'origine. La base de démonstration G1 du checkout principal n'a pas été touchée.
- **Marchés.** Les réglages qui rendent un canal vendeur ne sont pas créés par `npm run dev`.
- **Navigation de l'administration.** Sections dans l'ordre déclaré par les lots, libellés natifs en anglais. « Modifier par conversation » est tronqué dans la barre latérale à 1440 px.
- **Contre-épreuves** : non rejouées sur `67a5400`.

## Fiches V3 à préparer

Les trois fiches restent à détailler depuis cet état, sans lancer la vague :

| Fiche | Entrées apportées par G2 |
|---|---|
| S30 Livraison, retours et remboursements | Commandes `PaymentSettled` avec retenue confirmée ; incidents de paiement sans issue automatique (S20) ; la mesure ne rétrograde pas un paiement remboursé (S22) ; notifications par le transport S12 |
| S31 Audit SEO et sources de données | Boutique publiée par artefact, adresses `/<marché>/<langue>/…`, cache partitionné ; événements `site.published` et `site.rolled_back` sans consommateur |
| S32 Marque, campagnes et images | Médias et thème versionnés de S21 ; code de thème désactivé faute d'isolation éprouvée ; collecte de navigation sans consentement ni segmentation |

À arbitrer avant ou pendant V3 : essai du prestataire réel en sandbox, vocabulaire d'événements de vente, refus dans le contrat du consommateur S12, rejeu périodique de la mesure, consentement, Next.js, regroupement S01 de la navigation, fournisseur de l'édition par conversation, frontière système du constructeur de code de thème (Deno ou autre), les six « Reports V3 ».

## Rejouer

```sh
npm run build --workspace @ecom/commerce
npm run test:g2
npm run test:all
npm run demo:g2
```

`test:g2` laisse une copie froide de sa base ; `demo:g2` la restaure dans `.data/v2-g2-a/` au premier lancement et annonce les adresses. Les identifiants restent dans le fichier de session local.

## Ressources

Mise à jour du 30 novembre : `.data/v2-g2-a/` (API 4101, administration 5101, storefront 3101, PostgreSQL 5541), libres au départ, a servi au build et à la recette navigateur ; les simulateurs ont pris deux ports libres. Les recettes automatisées ont utilisé des ports libres. Tous les processus lancés sont arrêtés, ports de la session A vérifiés libres (`portsFreed: true`). Aucun processus d'une autre session n'a été arrêté.

Le worktree n'avait pas de `node_modules` : deux liens symboliques non versionnés pointaient vers ceux du dépôt principal le temps des contrôles, puis ont été retirés. Aucune installation n'a été lancée.
