# Décisions G2

29 novembre 2026, mis à jour le 30 novembre 2026 après la fusion de S21d et S21e (tête `67a5400`). Périmètre local S20, S21 (jalons 1 à 6) et S22.

## Composition et migrations

`vendure-config.ts` compose G1, puis `CheckoutPlugin`, `PublicationPlugin` et `MeasurementPlugin`. `g1-config.ts` garde la composition G1, comme `foundation-config.ts` garde G0 : les recettes de S20 et de S21 partent de `g1-config` et ajoutent leur plugin, et l'essai de montée de version fabrique sa base de départ avec elle. Sans ce fichier, ces recettes inscriraient deux fois leur plugin.

L'ordre appliqué par TypeORM suit les horodatages, tous dossiers confondus :

1. `InitialSchema1792513149156`
2. `Operations1792513200000`
3. `CatalogueS101794309752560`
4. `ContentPages1794355200000`
5. `PlatformActionProjection1794390000000`
6. `CheckoutS201795978715265`
7. `MeasurementS221795979173000`
8. `CheckoutPaymentS201795980577919`
9. `SiteEntries1795982392540`
10. `SiteRelease1795986493729`
11. `PageEditProposals1795989252468` (S21d)
12. `ThemeCode1795989360855` (S21e)

Les migrations de V2 s'intercalent entre lots. C'est sans effet : `CheckoutPayment` ne dépend que de `Checkout`, `SiteRelease` que de `SiteEntries`, `PageEditProposals` que des pages S11 (4) et des canaux, `ThemeCode` que des canaux et de ses propres tables. Les lots n'écrivent que dans leurs tables et dans le journal S12, créé en 2. Aucun fichier de migration n'a été renommé. Après application, TypeORM n'a plus aucune requête de schéma à exécuter. `synchronize` reste désactivé. Depuis `67a5400`, les recettes du socle, de G1 et de G2 attendent ces douze migrations dans cet ordre ; la recette de montée de version les applique sur une copie froide d'une base G1 (cas 2 de `test:g2`).

## Édition par conversation et code de thème

S21d et S21e sont fusionnées dans `feat/integration/g2` après G2 (`0bee0a0`, `094f91c`), puis G2 par-dessus (`e2b5e6e`). Leur composition commune est volontairement minimale :

- **Aucun `editProvider`** n'est passé à `PublicationPlugin.init`. L'écran « Modifier par conversation » se lit, mais n'offre pas de champ de demande (« Aucun fournisseur de modèle n'est configuré ») et l'API refuse toute demande avant appel. Le fournisseur déterministe de S21d reste dans sa recette ; un fournisseur payant serait de toute façon refusé dans cette version. Le choix d'un fournisseur revient à Victor.
- **`ThemeCodeService.builder` reste nul.** Le code libre est désactivé : création et consultation de propositions seulement ; construction, aperçu, approbation et publication répondent `THEME_CODE_DISABLED`. Brancher un constructeur demande une frontière système éprouvée, que S21e n'a pas obtenue : le jalon 6 n'est pas clos.

Au premier démarrage de G2, le rôle d'administration générale reçoit les permissions des nouveaux modules (`PublishSite`, `ReadMeasurement`, `ManageMeasurement`). Les autres rôles ne changent pas : ces permissions s'attribuent par canal.

## Journal de sortie : un aiguillage, un pont

En G1, le worker remettait toute sortie au consommateur des actions. Avec V2, le journal porte quatre familles d'événements. `PlatformPlugin` les aiguille :

| Événement | Traitement |
|---|---|
| `operations.*` | Consommateur des actions, inchangé |
| `checkout.order.confirmed` | Traduit pour la mesure (ci-dessous), puis acquitté |
| `checkout.payment.updated`, `checkout.confirmation.sent` | Acquittés : aucun consommateur en G2 |
| `commerce.order.placed`, `commerce.payment.observed` | Remis à `MeasurementService.receive` |
| `site.published`, `site.rolled_back` | Acquittés : aucun consommateur en G2 |
| Tout autre | Refusé comme en G1 ; il reste à remettre après son bail, sans retenir les suivants |

Quand le journal est vide, le worker appelle `markCaughtUp` : la mesure distingue alors un jour sans vente d'une remise arrêtée.

S20 et S22 avaient chacun proposé leur vocabulaire : S20 émet `checkout.*`, S22 lit `commerce.*` et exige de retrouver chaque événement dans le journal de sortie. Aucun des deux lots n'a été réécrit. `sales-bridge.ts` dérive de chaque `checkout.order.confirmed` deux événements, `commerce.order.placed` et `commerce.payment.observed`, et les écrit dans le journal. La dérivation ne dépend que de l'événement source (identifiants, dates, contenu) : une remise répétée réécrit les mêmes lignes. Ces événements portent la source `checkout`, seule source de ventes déclarée à la mesure, sans marqueur de remplacement. Leur séquence est nulle : la mesure relit la commande et le paiement dans Vendure avant d'écrire un fait.

La remise reste « au moins une fois ». Ce sont la réception dédupliquée et la relecture de Vendure qui garantissent le comptage unique, pas le transport.

## Points laissés ouverts par les lots

- **Confirmation de commande hors dossier d'action S12** (S20) : confirmé. Le message garde sa ligne durable, sa clé et le transport S12, sans approbation humaine.
- **Navigation hors `receiveEvent`** (S22) : confirmé. Le journal S12 met en quarantaine toute source navigateur ; la collecte garde sa réception propre.
- **Refus dans `Consumer.apply`** (S22, raccordement 8) : non traité. `journal.ts` appartient à S12 ; la demande est reportée à la préparation de V3. `MeasurementService.defer` reste en place.
- **Rejeu périodique des événements en attente** (S22) : non ajouté. Dans le parcours intégré, les événements de vente dérivent d'une confirmation déjà validée : Vendure les confirme toujours à la réception. Le rapprochement manuel reste disponible.
- **Contrat `Publication`** (S21, raccordement 15) : aucun changement de schéma. La valeur `page.kind = SiteSelection` est admise par convention ; l'identité du thème reste une dimension de cache hors contrat. Aucun fichier de `packages/contracts` n'est modifié.
- **Formats `PaymentAttempt` et `StockReservation`** (S20) : toujours non émis.
- **Next.js** (S21, raccordement 7) : non installé. Le storefront reste un serveur Node sans dépendance. La décision de dépendance revient à Victor.
- **Navigation commune** : les sections restent celles des lots (« Boutique et contenu » 30, « Activité » 50, « Mesure » 60, « Environnement local » 100 ; « Paiements » dans la section native des ventes). Un regroupement S01 n'est pas décidé ici.

## Secrets et simulateurs

Une session créée depuis G2 porte `storefrontPreviewSecret` et `paymentWebhookSecret`, 32 octets aléatoires chacun. Pour une session plus ancienne, le secret d'aperçu est dérivé du secret de cookie, comme dans la recette S21, et le paiement par prestataire est indisponible.

Le prestataire de paiement et le transport email restent des simulateurs locaux, ceux de S20 et de S12. L'API ne les connaît que par `ECOM_PAYMENT_SIMULATOR_URL` et `ECOM_LOCAL_MAIL_URL`, refusées hors de `127.0.0.1`. Sans la première, `payCheckout` refuse ; sans la seconde, la commande est confirmée sans message.

## Marchés vendeurs

Un canal vend quand il a une zone de livraison et de taxe par défaut contenant ses pays, un taux de taxe, un mode de livraison et un moyen de paiement sur le handler `checkout-provider-payment` avec le contrôle `checkout-reservation-current`. La recette pose ces réglages par l'API d'administration ; `npm run dev` ne les crée pas.

## Storefront : achat et mesure

Le parcours d'achat est le raccordement de S21 à S20. Il vit dans `apps/storefront/src/purchase.ts` et ne réécrit rien du rendu publié.

- **Aucun script.** Chaque étape est un formulaire traité par le serveur du storefront, qui appelle la Shop API avec la session de l'acheteur. La CSP passe de `form-action 'none'` à `'self'`, seulement quand l'achat est activé.
- **Une session par marché.** Le jeton Vendure de l'acheteur est gardé dans un cookie `HttpOnly` limité à `/<marché>`. Un panier belge n'existe pas aux États-Unis.
- **Cache intact.** Le rendu public d'un produit porte le même formulaire pour tous. Les pages du parcours sont privées, `no-store`, et n'entrent pas dans le cache.
- **Origine du formulaire.** Un formulaire n'est accepté que d'une page de la boutique : `Sec-Fetch-Site: same-origin`, ou à défaut l'origine du site. La politique `no-referrer` faisait envoyer `Origin: null` à Chromium et bloquait tout achat réel ; elle devient `same-origin` quand l'achat est activé. La recette navigateur a révélé ce défaut, que les appels HTTP de test ne voyaient pas.
- **Seule la commande confirme.** Un paiement réglé, refusé, en attente ou inconnu renvoie vers une page qui relit la commande. Tant que l'issue est ouverte, aucun second paiement n'est proposé.
- **Paiement simulé.** L'étape de paiement propose trois issues du simulateur. Un prestataire réel la remplacera par son formulaire.
- **Thème `boutique@1.3.0`.** Le bouton d'achat et les styles des formulaires changent le rendu, donc l'identité du thème.

La mesure part du serveur du storefront, sans script : `page_view`, `product_view`, `cart_add`, `checkout_start`, avec un identifiant aléatoire gardé 30 minutes dans un cookie propre au site. L'API n'en garde qu'un condensat. Un navigateur qui envoie `Sec-GPC: 1` n'est pas mesuré. Le recueil du consentement n'est pas réalisé.

Achat et mesure sont des options du storefront, absentes par défaut : les recettes S21 tournent sans elles et passent inchangées. `npm run dev` les active.

## Workspace

`apps/storefront` rejoint les workspaces. Le verrou a été régénéré hors ligne (`npm install --package-lock-only --offline`) dans une copie des manifestes : douze lignes ajoutées, aucun paquet tiers. Aucune installation n'a touché `node_modules`.

## Ressources

Session A : `.data/v2-g2-a/`, API 4101, administration 5101, storefront 3101, PostgreSQL 5541, libres et utilisés par la démonstration et la recette navigateur. Les simulateurs prennent deux ports libres. Les recettes automatisées utilisent des ports libres sous `.data/g2-verify-*`. Aucun processus d'une autre session n'a été arrêté.
