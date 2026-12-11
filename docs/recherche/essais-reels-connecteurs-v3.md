# Essais réels sans dépense pour les connecteurs de V3

Recherche pour l'issue #6 (carte : issue #3). Toutes les pages ont été consultées le **11 décembre 2026**.

## Question

Pour chaque fournisseur candidat de V3 : existe-t-il un bac à sable ou un palier gratuit, que couvre-t-il, quelles limites, et que faut-il pour l'ouvrir (compte, vérification, moyen de paiement) ?

## Méthode et limites

- Sources : documentation, pages de tarifs et conditions publiées par chaque fournisseur. Aucun article tiers.
- Aucun compte créé, aucune dépense, aucune clé lue ou écrite. Rien de ce qui suit n'a donc été essayé : ce sont des lectures de documentation, pas des preuves d'exécution.
- Les pages ont été lues par un outil de récupération qui en extrait les passages utiles. Les citations entre guillemets viennent de ces extraits ; elles sont à relire sur la page d'origine avant de fonder une décision dessus.
- Périmètre : les fournisseurs utiles à V3 (S30, S31, S32). HeyGen, Creatomate, Klaviyo, Zernio et Google Ads figurent dans la section 8 du cahier produit mais servent des lots postérieurs ; ils ne sont pas traités.
- Aucun prestataire de paiement n'est nommé dans le projet. Stripe, Mollie et Adyen sont pris comme exemples courants en Europe, sans recommandation.

## Réponse courte

| Fournisseur | Bac à sable ou palier gratuit | Ce que l'essai couvre | Limites | Pour l'ouvrir |
|---|---|---|---|---|
| DataForSEO | Bac à sable gratuit ; 1 $ de crédit d'essai sur les nouveaux comptes | Toutes les API, structure de réponse identique à la production | Données factices dans le bac à sable ; premier rechargement de 50 $ minimum | Compte DataForSEO. Carte : non précisé |
| API Search Console | API entièrement gratuite, pas de bac à sable | Données réelles d'une propriété | Quotas par site, utilisateur et projet ; il faut une propriété avec des données | Compte Google, droit sur une propriété, projet Google API Console, OAuth 2.0 |
| Runway (API) | Aucun palier gratuit ni mode test trouvé | — | Paiement minimal de 10 $ pour commencer | Compte développeur, projet, crédits achetés |
| Google Gemini API, images | Palier gratuit « Not available » pour tous les modèles d'image lus | — | Payant uniquement | Facturation activée |
| Stability AI | 25 crédits gratuits (1 crédit = 0,01 $) | Quelques générations | Volume très faible ; coût par image non lu | Compte. Carte : non précisé |
| Black Forest Labs (FLUX) | Aucun crédit gratuit mentionné | — | 1 crédit = 0,01 $ | Non précisé |
| OpenAI, images | Aucun palier gratuit sur la page de tarifs | — | Facturé au jeton | Crédits achetés |
| Google Gemini API, texte | Palier gratuit sur les modèles Flash et Flash-Lite | Appels réels | Contenus utilisés pour améliorer les produits Google ; réservé au développement : un client proposé à des utilisateurs de l'EEE, de Suisse ou du Royaume-Uni impose le palier payant | Compte Google, projet actif, 18 ans |
| Anthropic (Claude API) | Aucun crédit gratuit mentionné | — | Crédits prépayés | Compte Console, achat de crédits |
| OpenAI, texte | Un palier « Free » existe dans les limites d'usage, sans gratuité confirmée par la page de tarifs | Non établi | Voir incertitudes | Compte dans une zone autorisée |
| Mistral | Mode gratuit sans usage de l'API | — | Les appels échouent (HTTP 402) sans crédits prépayés | Crédits prépayés |
| Stripe | Bacs à sable gratuits, sans mouvement d'argent | Paiements, remboursements, litiges, virements simulés, webhooks | Cinq bacs à sable par compte ; tarification IC+ non testable | Compte Stripe (bac à sable dès la création). Variante sans compte par la CLI, valable 7 jours |
| Mollie | Mode test par clé de test | Statuts de paiement, remboursements, rétrofacturations, webhooks | EUR uniquement ; pas de mode test pour les opérations d'entreprise | Compte Mollie et profil de site |
| Adyen | Compte de test gratuit | Paiements, modifications, webhooks, codes de résultat, 3D Secure 2 | Aucune garantie d'accès au réel ; réglages de test non recopiés | Inscription au compte de test (voir incertitudes) |

Lecture pour la carte :

- **Essai réel gratuit possible** : les trois prestataires de paiement, l'API Search Console, le bac à sable DataForSEO (contrat et forme des réponses seulement), le palier gratuit texte de Gemini.
- **Essai réel de génération d'images sans dépense** : rien de solide. Seuls les 25 crédits de Stability AI le permettent, pour une poignée d'images. Runway, le candidat du cahier produit, demande 10 $ au minimum.
- **Données SEO réelles sans dépense** : limitées au crédit d'essai de 1 $ de DataForSEO et à Search Console.

## Détail par fournisseur

### DataForSEO

Faits vérifiés :

- Le bac à sable est gratuit : « Sandbox is completely free for any registered user at DataForSEO », « Your account will not be charged for using Sandbox endpoints ». Source : https://docs.dataforseo.com/v3/appendix/sandbox/
- Il couvre toutes les API, méthodes Live comprises, à l'adresse `https://sandbox.dataforseo.com/v3/$path`. Même source.
- Les résultats sont factices : « All the results you receive within Sandbox contain dummy data », mais « the structure and fields of the sandbox response are identical to that of the actual API response ». Même source.
- Mêmes limites de débit qu'en production ; une seule tâche par appel pour les méthodes Live. Même source.
- Il s'utilise avec les identifiants d'API du compte. Même source.
- Les nouveaux comptes reçoivent un crédit d'essai : « use your $1 trial credit available to new accounts ». Source : https://dataforseo.com/pricing
- Paiement à l'usage, sans abonnement ; « The minimum account top-up is $50 » ; les fonds n'expirent pas. Même source.

Non vérifié :

- Si l'inscription demande une carte ou une vérification du compte : la page de tarifs ne le dit pas.
- Ce que 1 $ permet par module (résultats de recherche, mots-clés, backlinks) : les prix unitaires n'ont pas été relevés.

Conséquence : le bac à sable prouve le contrat du connecteur (authentification, forme des réponses, gestion des tâches), pas la qualité des données par marché que le cahier produit demande de vérifier.

### API Search Console

Faits vérifiés :

- « All use of Google Search Console API is free of charge », sous réserve des limites d'usage. Source : https://developers.google.com/webmaster-tools/pricing
- Quotas Search Analytics : 1 200 requêtes par minute par site et par utilisateur ; 40 000 par minute et 30 000 000 par jour par projet. S'y ajoute un quota de charge, mesuré par tranches de 10 minutes et d'un jour, plus lourd quand on groupe ou filtre par page ou par requête et quand la plage de dates s'allonge. Source : https://developers.google.com/webmaster-tools/limits
- Inspection d'URL : 2 000 par jour et 600 par minute par site. Même source.
- Prérequis : « You need a Google Account to use this API » ; « Your account must have the appropriate Search Console permission on a given property » ; création d'un projet dans la Google API Console ; « All Search Console APIs except the Testing Tools API require OAuth2 credentials ». Source : https://developers.google.com/webmaster-tools/v1/prereqs
- Portées OAuth : `webmasters` (lecture et écriture) et `webmasters.readonly`. Source : https://developers.google.com/webmaster-tools/v1/how-tos/authorizing
- Obtenir le droit de propriétaire suppose de vérifier la propriété du site (fichier HTML, balise, Google Analytics, Tag Manager, fournisseur de nom de domaine). Source : https://support.google.com/webmasters/answer/9008080?hl=en

Non vérifié :

- L'emploi d'un compte de service avec l'API Search Console : la page d'autorisation ne le mentionne que pour l'API Testing Tools.
- Les contraintes de l'écran de consentement OAuth (mode test, validation de l'application) : non recherchées.

Conséquence : pas de bac à sable ni de données de démonstration. Un essai réel demande une propriété existante avec des données de recherche ; le projet ne publie aucun site, donc il faudrait une propriété déjà détenue par Victor ou un marchand.

### Runway et autres générateurs d'images

Runway, faits vérifiés :

- Crédits à 0,01 $ l'unité, achetés dans le portail développeur. Images : `gen4_image` à 5 crédits (720p) ou 8 crédits (1080p), `gen4_image_turbo` à 2 crédits par image. Source : https://docs.dev.runwayml.com/guides/pricing/
- « A minimum payment of $10 (at $0.01 per credit) is required to get started. » Source : https://docs.dev.runwayml.com/guides/setup/
- Palier 1 par défaut : 200 images par jour, 2 générations d'image simultanées, 100 $ de dépense mensuelle au plus. Source : https://docs.dev.runwayml.com/usage/tiers/
- Aucune des trois pages ne mentionne de crédits gratuits, d'essai ou de mode test.

Runway, non vérifié : l'usage des crédits d'un abonnement à l'application web avec l'API (la page de tarifs ne le dit pas).

Autres générateurs, faits vérifiés :

- Google Gemini API : le palier gratuit est « Not available » pour tous les modèles d'image affichés, dont Gemini 3.1 Flash Image à 0,067 $ par image 1K. Source : https://aistudio.google.com/docs/pricing (redirection depuis ai.google.dev)
- Stability AI : « Get started with 25 free credits », « 1 credit = $0.01 ». Source : https://docs.stability.ai/pricing (redirection depuis platform.stability.ai)
- Black Forest Labs : « 1 credit = $0.01 USD », tarification FLUX.2 au mégapixel ; aucun crédit gratuit mentionné. Source : https://docs.bfl.ai/quick_start/pricing
- OpenAI : la génération d'image est facturée au jeton (gpt-image-2 : 30 $ par million de jetons d'image en sortie) ; aucun palier gratuit sur la page. Source : https://developers.openai.com/api/docs/pricing

Non vérifié : le coût en crédits d'une image Stability AI (la page lue ne listait que les modèles audio), donc le nombre d'images que couvrent les 25 crédits ; les prix par image de Black Forest Labs ; la présence d'Imagen dans la partie non lue de la page de tarifs Gemini.

### Fournisseurs de modèles de langage

S31 est déterministe et n'en utilise pas ; la question concerne S32 et la suite.

Google Gemini API, faits vérifiés :

- Palier gratuit (« Free of charge ») sur les modèles Flash et Flash-Lite ; « Not available » sur les modèles les plus avancés. Source : https://aistudio.google.com/docs/pricing
- Palier gratuit : « Content used to improve our products » ; palier payant : non utilisé. Même source.
- « You may use only Paid Services when making API Clients available to users in the European Economic Area, Switzerland, or the United Kingdom. » ; « You must be 18 years of age or older to use the APIs. » Source : https://aistudio.google.com/docs/terms
- Le palier gratuit demande un projet actif, certains projets devant être vérifiés ; le palier 1 demande la facturation activée. Les limites en vigueur s'affichent dans AI Studio. Source : https://aistudio.google.com/docs/rate-limits
- La France figure parmi les régions disponibles. Source : https://aistudio.google.com/docs/available-regions

Anthropic, faits vérifiés :

- « Claude API and playground usage is billed through prepaid usage credits. » Les crédits expirent un an après l'achat. Aucun crédit gratuit pour les nouveaux comptes n'est mentionné. Source : https://support.claude.com/en/articles/8977456-how-do-i-pay-for-my-api-usage
- Les nouvelles organisations peuvent démarrer dans un palier « Evaluation » aux limites réduites. Source : https://platform.claude.com/docs/en/api/rate-limits

OpenAI, faits vérifiés :

- Le tableau des paliers d'usage comporte un palier « Free » (condition : zone géographique autorisée ; limite : 100 $ par mois), puis « Build » à partir de 5 $ de crédits achetés. Source : https://developers.openai.com/api/docs/guides/rate-limits
- La page de tarifs ne mentionne ni palier gratuit ni crédits offerts pour les modèles. Source : https://developers.openai.com/api/docs/pricing

Mistral, faits vérifiés :

- « Free mode includes a monthly allowance for trying Vibe and Studio, but no API usage. » Les requêtes faites avec une clé échouent en HTTP 402 tant que le paiement à l'usage par crédits prépayés n'est pas activé. Source : https://docs.mistral.ai/deployment/ai-studio/tier

Non vérifié : le montant minimal d'achat de crédits chez Anthropic, OpenAI et Mistral ; ce que le palier « Free » d'OpenAI permet réellement sans paiement.

### Prestataires de paiement

Stripe, faits vérifiés :

- Un bac à sable est un environnement de test isolé : les paiements n'y sont pas traités par les réseaux de cartes, aucun argent ne circule. Source : https://docs.stripe.com/sandboxes
- « After you create a Stripe account, Stripe places you in a sandbox. » Les paiements réels demandent de configurer le compte et de passer aux clés du mode réel. Source : https://docs.stripe.com/testing-use-cases
- On y obtient des objets Refund simulés ; remboursement total et partiel, litiges, virements réussis et échoués figurent dans les cas de test. Même source.
- Jusqu'à cinq bacs à sable par compte, sans compter l'ancien mode test ; mêmes limites de débit. Même source et https://docs.stripe.com/sandboxes/dashboard/manage
- Limites : tarification IC+ non testable ; pas de liaison entre le bac à sable d'une plateforme Connect et ceux de ses comptes connectés. Source : https://docs.stripe.com/sandboxes
- Par défaut, aucun email n'est envoyé aux clients depuis un bac à sable. Source : https://docs.stripe.com/testing-use-cases
- La CLI peut créer un bac à sable temporaire sans compte, avec des clés de test, qui expire après 7 jours s'il n'est pas rattaché à un compte ; la commande demande une adresse email. Source : https://docs.stripe.com/cli/sandbox

Mollie, faits vérifiés :

- Le mode test s'utilise avec la clé de test ; les données de test sont isolées du mode réel ; les moyens de paiement y sont actifs immédiatement, même affichés en attente. Source : https://docs.mollie.com/reference/testing
- On peut y tester les statuts de paiement, les remboursements et les rétrofacturations ; l'API se comporte de la même façon dans les deux modes. Même source.
- Limites : EUR uniquement ; les points d'API liés aux opérations d'entreprise n'ont pas de mode test. Même source.
- Il faut un compte et un profil de site pour générer les clés de test et réelle. Source : https://docs.mollie.com/reference/authentication
- Ordre de la liste de mise en service : inscription, vérification de l'email, profil d'entreprise « to start the verification process », clé de test, puis clé réelle. Source : https://docs.mollie.com/docs/go-live-checklist

Adyen, faits vérifiés :

- « Get started with Adyen by creating a free test account. » ; ce compte donne accès à l'espace client de test. Source : https://docs.adyen.com/set-up-adyen-payments
- « A test account lets you try out Adyen's integrations, but does not guarantee that you will be able to process live payments. » ; « The settings from your test account are not copied to your live account. » Même source.
- L'environnement de test couvre les paiements et leurs modifications, les webhooks, les codes de résultat, la tokenisation et 3D Secure 2. Source : https://docs.adyen.com/development-resources/testing/

Non vérifié :

- Stripe : ce qu'un compte non activé peut faire au-delà du bac à sable ; les fonctions indisponibles dans un bac à sable créé sans compte.
- Mollie : que la clé de test fonctionne avant la fin de la vérification de l'entreprise. L'ordre de la liste le suggère, aucune page lue ne l'affirme. L'article d'aide correspondant a refusé la lecture automatique (HTTP 403).
- Mollie : la gratuité du mode test n'est écrite nulle part dans les pages lues.
- Adyen : la page d'inscription affichait « Sign up currently unavailable » lors de la lecture (https://www.adyen.com/signup). Il peut s'agir d'un artefact de la lecture automatique ou d'une fermeture réelle ; à vérifier dans un navigateur. Champs demandés et conditions d'éligibilité non lus.
- Adyen : la page de test ne nomme pas les remboursements, seulement les « modifications » de paiement.

## Incertitudes à lever avant de décider

1. Adyen : l'inscription au compte de test est-elle ouverte ? À vérifier à la main.
2. Mollie : la clé de test est-elle utilisable avant la vérification de l'entreprise ?
3. DataForSEO : l'inscription demande-t-elle une carte, et que couvre 1 $ pour les modules retenus par S31 ?
4. Stability AI : combien d'images pour 25 crédits ?
5. OpenAI : le palier « Free » donne-t-il un usage sans paiement ?
6. Search Console : quelle propriété réelle servirait à l'essai, le projet ne publiant aucun site ?
7. Les tarifs et paliers gratuits changent souvent ; ces relevés datent du 11 décembre 2026.
