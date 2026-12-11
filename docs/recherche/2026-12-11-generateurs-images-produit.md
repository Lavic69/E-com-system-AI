# Générateurs d'images à partir de références produit : Runway et trois alternatives

- Ticket : issue #8 (carte : issue #3, lot S32).
- Date de consultation de toutes les sources : 11 décembre 2026.
- Nature : recherche documentaire. Aucune image générée, aucun compte créé, aucune dépense.
- Ce document donne des faits et des compromis. Il ne recommande pas de fournisseur : la décision revient au propriétaire dans un autre ticket.

## Méthode et limites de lecture

- Sources : documentation API, pages de tarifs et conditions d'utilisation publiées par les fournisseurs eux-mêmes. Les annonces et billets des fournisseurs sont signalés comme tels : ce sont des affirmations commerciales, pas des mesures.
- La spécification OpenAPI de Runway a été téléchargée et lue directement. Les autres pages ont été lues par un outil qui extrait les passages demandés ; plusieurs pages longues ont été lues par tranches. Les citations sont à revérifier sur la page d'origine avant tout engagement contractuel.
- Les prix sont en dollars américains, hors taxes, tels qu'affichés le jour de la consultation.
- Aucun fournisseur ne publie de mesure de fidélité à un produit réel (forme, logo, emballage). Ce point ne se tranche pas par la documentation : voir la section « Ce que la documentation ne permet pas de conclure ».

## Candidats retenus et raison du choix

Critères : API publique en libre-service, images de référence acceptées en entrée, tarif publié, conditions d'utilisation publiées.

| Candidat | Pourquoi il est dans la comparaison |
|---|---|
| Runway (API, modèles `gen4_image`, `gen4_image_turbo`, recettes produit) | Candidat cité par le cahier produit (section 8). Même fournisseur que pour la vidéo. |
| Google (API Gemini, modèles « Nano Banana ») | Documente une limite distincte pour les « objets en haute fidélité » parmi les références ; filigrane SynthID documenté. |
| OpenAI (API Images, famille GPT Image 2.x) | Jusqu'à 16 images en entrée ; C2PA et SynthID documentés ; propriété des sorties écrite dans le contrat. |
| Black Forest Labs (API FLUX : FLUX 3 Image, FLUX.2) | Rôle « product » documenté pour les références ; C2PA documenté ; conditions propres à l'Union européenne ; points d'accès régionaux UE. |

Non retenus, sans vérification approfondie dans cette recherche : Adobe Firefly Services, Bria, Ideogram, Seedream, Midjourney. Bria, Ideogram et Seedream apparaissent toutefois dans le catalogue de l'API Runway (voir plus bas), ce qui permettrait de les essayer sans second contrat.

Fait qui change la lecture de la comparaison : l'API Runway ne sert pas seulement les modèles de Runway. Son point d'accès `POST /v1/text_to_image` accepte trente variantes de modèle, dont des modèles Google (`nano_banana_3`, `gemini_image3_pro`, `gemini_image3.1_flash`), OpenAI (`gpt_image_2`, `gpt_image_2_5_*`, `gpt_image_2_6_*`), Seedream, Bria, Ideogram, MiniMax et Grok. Source : https://docs.dev.runwayml.com/openapi.json. Les modèles FLUX n'y figurent pas pour l'image.

## Tableau comparatif

| Critère | Runway (`gen4_image`) | Google (Nano Banana 3 / 2.1, Gemini 3 Pro Image) | OpenAI (GPT Image 2.x) | Black Forest Labs (FLUX 3 Image, FLUX.2) |
|---|---|---|---|---|
| Références acceptées | 3 au plus, avec étiquette appelée dans le prompt (`@etiquette`) | 14 au plus, dont 10 « objets en haute fidélité » (6 pour Gemini 3 Pro Image) | 16 au plus | 10 (FLUX 3 Image), 8 par API (FLUX.2) |
| Fidélité au produit telle que documentée | Aucune promesse chiffrée. La recette `product_campaign_image` décrit une « image produit à préserver ». | Limite « haute fidélité » par objet ; conseil de décrire le logo en détail pour le préserver | Entrées traitées en haute fidélité automatiquement ; la doc reconnaît des écarts possibles sur les éléments de marque | Rôle « product » (forme, couleur, étiquette à conserver) ; masque qui verrouille des pixels à l'identique |
| Mode d'appel | Asynchrone, tâche à interroger (pas plus d'une fois toutes les 5 s) | Synchrone ; lot à moitié prix | Synchrone, diffusion partielle possible ; lot à moitié prix | Asynchrone, interrogation ou webhook |
| Formats d'entrée | JPEG, PNG, WebP ; URL HTTPS (16 Mo), data URI (5 Mo), dépôt éphémère (200 Mo) | PNG et JPEG dans les exemples, liste complète non relevée | URL ou base64 ; moins de 50 Mo par image | URL ou base64 ; 256 × 256 px au minimum, 16 Mpx au plus (FLUX 3) |
| Sorties | 16 formats fixes de 720 × 720 à 1920 × 1080 ; type de fichier non documenté | 1K, 2K, 4K (8K sur Nano Banana 3) ; PNG, JPEG | Jusqu'à 3840 × 2160 ; PNG, JPEG, WebP | Jusqu'à 4 Mpx (FLUX.2), 4K (FLUX 3) ; type de fichier non relevé |
| Durée de vie des URL de résultat | 24 à 48 h | Sans objet (image dans la réponse) | Sans objet (image dans la réponse) | 10 minutes |
| Délai documenté | Aucun pour l'image | « Plusieurs minutes » possibles en 4K/8K ; délai client de 300 s conseillé | « Jusqu'à 2 minutes » pour les prompts complexes | Aucun |
| Prix d'une image vers 1K avec une référence | 0,05 $ (720p), 0,08 $ (1080p) ; turbo 0,02 $ | 0,0336 $ (Nano Banana 3, 1K) ; 0,134 $ (Gemini 3 Pro Image) ; plus les jetons d'entrée | Au jeton : 30 $ par million en sortie, 8 $ en entrée image ; pas de grille par image publiée pour 2.5 et 2.6 | 0,048 $ (FLUX 3 Image 1K, références incluses) ; 0,045 $ (FLUX.2 [pro], 1 Mpx + 1 référence) |
| Propriété et usage commercial | Runway ne revendique pas la propriété et ne restreint pas l'usage commercial | Google ne revendique pas la propriété ; l'utilisateur répond de l'usage | Le client « possède toute la Sortie » | L'utilisateur possède la Sortie ; usage commercial écrit |
| Entraînement sur les contenus du client | Oui selon les conditions générales ; engagement contraire seulement en contrat Entreprise | Non sur les services payants ; oui sur les services gratuits | Non, sauf accord explicite | Non précisé dans les conditions lues |
| Provenance | C2PA annoncé pour les sorties des « modèles propres à Runway » ; rien dans la doc API | SynthID sur toutes les images ; C2PA selon un billet Google, absent de la page de doc principale | C2PA et SynthID ; API de vérification | C2PA signé sur tous les points d'accès rendant une image ; retrait interdit par contrat |

## Détail par fournisseur

### Runway

**API et formats**

- Point d'accès `POST /v1/text_to_image`, en-tête `X-Runway-Version: 2024-11-06`. Réponse : identifiant de tâche et coût estimé. Lecture par `GET /v1/tasks/{id}` jusqu'à `SUCCEEDED` ou `FAILED` ; la spec demande de ne pas attendre de mise à jour plus fréquente qu'une fois toutes les cinq secondes. Source : https://docs.dev.runwayml.com/openapi.json et https://docs.dev.runwayml.com/api/.
- `gen4_image` : prompt de 1 000 caractères au plus, `seed` reproductible (« résultats similaires » pour une requête identique), 16 valeurs de `ratio` entre 720 × 720 et 1920 × 1080, `referenceImages` de 0 à 3 éléments. Chaque référence porte une `uri` et une étiquette facultative de 3 à 16 caractères. `gen4_image_turbo` exige au moins une référence. Source : spec OpenAPI.
- Entrées : JPEG, PNG, WebP ; pas de GIF. URL HTTPS limitée à 16 Mo, data URI à 5 Mo (environ 3,3 Mo de fichier), dépôt éphémère jusqu'à 200 Mo, valable 24 h. Le serveur qui héberge l'URL doit répondre à `HEAD`, fournir `Content-Type` et `Content-Length`, sans redirection. Runway déconseille les références de moins de 640 × 640 px ou de plus de 4K et peut les redimensionner. Source : https://docs.dev.runwayml.com/assets/inputs/.
- Sorties : tableau d'URL qui expirent en 24 à 48 h ; Runway attend que le client télécharge et stocke lui-même les fichiers et ne les expose pas directement. Le type de fichier des images n'est pas documenté. Source : https://docs.dev.runwayml.com/assets/outputs/.
- Recettes dédiées au commerce, versionnées par date (`2026-06`) : `product_campaign_image` (« quatre images de campagne de mode à partir d'une image produit et d'un brief de style » ; le champ image est décrit comme « image produit à préserver dans la campagne générée »), `marketing_stock_image` (logo de marque facultatif en référence), et pour la vidéo `product_ad`, `product_swap`, `product_ugc`. Source : spec OpenAPI.

**Fidélité documentée**

- La documentation API ne contient aucune garantie ni mesure sur les formes, logos ou emballages.
- L'annonce de l'API Gen-4 Image (16 mai 2025) ne fait pas de promesse propre ; elle cite un client qui parle de « visuels produit » déclinés « avec une précision constante et répétable ». C'est un témoignage commercial. Source : https://runway.com/news/introducing-runway-api-for-gen-4-images.
- La recette `product_campaign_image` vise la mode. Rien n'indique son comportement sur un emballage, un flacon ou un logo imprimé.

**Délais et limites**

- Aucun temps de génération publié pour l'image.
- Paliers d'usage pour les modèles d'image : palier 1 (par défaut) 2 tâches simultanées et 200 générations par jour, plafond de 100 $ par mois ; palier 2 (après 50 $ achetés) 3 et 1 000 ; palier 3 (après 100 $) 5 et 2 000. Au-delà de la simultanéité, la tâche passe en `THROTTLED` et attend. Source : https://docs.dev.runwayml.com/usage/tiers/.
- Annuler une tâche déjà en cours (`RUNNING`) ne rembourse pas les crédits. Source : spec OpenAPI, `DELETE /v1/tasks/{id}`.

**Coût**

- 1 crédit = 0,01 $. `gen4_image` : 5 crédits en 720p, 8 en 1080p. `gen4_image_turbo` : 2 crédits. Aucun supplément par référence n'est indiqué pour ces deux modèles. Source : https://docs.dev.runwayml.com/guides/pricing/.
- `product_campaign_image` : la page indique « 36 crédits par image 1080p (4 images générées par appel) ». Lecture la plus directe : 0,36 $ par image, 1,44 $ par appel. La formulation reste ambiguë.
- `marketing_stock_image` : 8 crédits par appel plus 1 à 20 crédits par image ; 88 crédits (0,88 $) avec les réglages par défaut (4 images, qualité haute).
- Modèles tiers servis par Runway, pour repère : `nano_banana_3` 4 crédits (1K), `gemini_image3_pro` 20 crédits (1K/2K), `gpt_image_2_6_flare` 5 à 11 crédits en carré 1K selon la qualité, plus 1 crédit par référence. Ce sont les prix de revente de Runway, pas ceux des éditeurs.
- La page de tarifs ne dit pas si une tâche échouée ou refusée par la modération est facturée.

**Droits**

- Conditions d'utilisation, mises à jour le 23 octobre 2026, section 4.4 : Runway « ne revendique la propriété d'aucune de vos Entrées ou Sorties » et « ne restreint pas votre usage commercial de vos Sorties », sous réserve de respecter l'accord. Source : https://runway.com/terms-of-use.
- Même section : l'utilisateur accorde à Runway une licence « non exclusive, irrévocable, perpétuelle, mondiale, gratuite, transférable et sous-licenciable » sur ses Entrées et Sorties, et celles-ci « peuvent être utilisées par la Société pour entraîner et améliorer ses modèles ». Aucune option de refus n'est décrite dans la page lue.
- Une page du site développeur de Runway (publiée le 23 septembre 2026, mise à jour le 26 octobre 2026) indique qu'en contrat Entreprise Runway « s'engage contractuellement à ne pas s'entraîner sur vos données ». Source : https://dev.runwayml.com/learn/commercial-use.
- Section 1 des conditions : une application mise à disposition d'utilisateurs finaux doit afficher de façon visible une mention « Powered by Runway » avec lien. Section 5 : interdiction d'utiliser les services ou les sorties pour créer ou améliorer un produit concurrent. La portée exacte de ces deux clauses pour un logiciel auto-hébergé où le marchand apporte sa propre clé est à faire lire sur le texte complet.
- Section 10.1 : les sorties peuvent ne pas être uniques.
- L'utilisateur garantit détenir les droits sur ses entrées (section 3.1). Aucune clause ne traite spécifiquement des marques.
- L'article d'aide « Usage rights » de Runway n'a pas pu être lu (HTTP 403).

**Provenance**

- La documentation API et la spec OpenAPI ne mentionnent ni C2PA, ni filigrane, ni métadonnées de provenance (recherche dans la spec : zéro occurrence de « C2PA » et de « watermark »).
- Une page produit de Runway indique : « Les sorties des modèles propres à Runway portent aussi des identifiants de contenu C2PA sur toutes les offres », et précise qu'un petit filigrane visible est appliqué aux images de l'offre gratuite de l'application. Source : https://runway.com/product/ai-video-generator.
- Un billet de recherche du 7 octobre 2024 dit que Runway a adopté les standards C2PA et ajoute « des filigranes invisibles à chaque génération ». Source : https://runway.com/research/foundations-for-safe-generative-media.
- La page sécurité indique que les clients Entreprise « peuvent utiliser des fonctions de provenance de contenu pour la vérification des ressources ». Source : https://runway.com/data-security.
- Non établi par la documentation : la présence d'un manifeste C2PA dans un fichier récupéré par l'API, son contenu, et le cas des modèles tiers servis par Runway.

### Google (API Gemini, modèles Nano Banana)

**API et formats**

- Modèles d'image listés : `gemini-nano-banana-3`, `gemini-nano-banana-2.1`, `gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image`, `gemini-3-pro-image`, et `gemini-2.5-flash-image` (déprécié, arrêt annoncé au 15 mars 2027). Source : https://aistudio.google.com/docs/image-generation (redirection depuis https://ai.google.dev/gemini-api/docs/image-generation) et https://aistudio.google.com/docs/pricing.
- Références : 14 images au plus. Pour Nano Banana 3, 2.1 et Gemini 3.1 Flash Image : « jusqu'à 10 images d'objets en haute fidélité » et jusqu'à 4 images de personnages. Pour Gemini 3 Pro Image : 6 objets en haute fidélité, 5 personnages, 3 références de style. Gemini 3.1 Flash Lite Image est indiqué comme « non optimisé pour plusieurs références ».
- Sorties : 1K, 2K, 4K, plus 8K sur Nano Banana 3 ; PNG ou JPEG ; fond transparent en PNG ; SVG en couches sur Nano Banana 3.
- Appel synchrone ; un mode par lot existe à moitié prix pour plusieurs modèles.

**Fidélité documentée**

- La doc parle d'objets inclus « en haute fidélité » sans définir ni mesurer ce terme.
- Conseil explicite : pour que des détails critiques « comme un visage ou un logo » soient préservés pendant une retouche, les décrire en grand détail dans le prompt. La préservation n'est donc pas présentée comme acquise.
- Le guide développeur de Nano Banana 3 (blog Google Cloud, 9 décembre 2026) dit que plusieurs références permettent de garder « sujets, vêtements, accessoires et détails de marque cohérents » et cite le stylisme de catalogue et la composition multi-produits. Affirmation de l'éditeur. Source : https://cloud.google.com/blog/topics/developers-practitioners/devs-guide-to-nano-banana-3.
- Limite documentée : le modèle peut ne pas produire le nombre exact d'images demandé.

**Délais**

- Pas de délai type publié. La doc conseille un délai client de 300 secondes ou plus pour les sorties 4K/8K et les décompositions complexes, qui « peuvent prendre plusieurs minutes » au niveau de réflexion élevé. Le paramètre `thinking_level` arbitre entre qualité et latence.

**Coût**

- Nano Banana 3 et 2.1 : 0,0336 $ (1K), 0,0504 $ (2K), 0,113 $ (4K) par image ; 0,3402 $ en 8K (Nano Banana 3). Entrées à 1,50 $ par million de jetons. Lot : moitié prix.
- Gemini 3.1 Flash Image : 0,067 $ (1K), 0,101 $ (2K), 0,151 $ (4K). Gemini 3.1 Flash Lite Image : 0,0336 $ (1K).
- Gemini 3 Pro Image : 0,134 $ (1K/2K), 0,24 $ (4K) ; environ 0,0011 $ par image d'entrée.
- Pas de palier gratuit pour ces modèles d'image selon la page de tarifs.
- Source : https://aistudio.google.com/docs/pricing. Le nombre de jetons facturés par image de référence n'a pas été relevé pour Nano Banana 3.

**Droits**

- Conditions de l'API Gemini, en vigueur au 23 mars 2026 : Google « ne revendiquera pas la propriété » du contenu généré ; l'utilisateur est responsable de son usage. Sur les services payants, Google n'utilise pas les prompts ni les réponses pour améliorer ses produits ; sur les services gratuits, il les utilise. Pour des utilisateurs dans l'Espace économique européen, seuls les services payants sont autorisés. Source : https://aistudio.google.com/docs/terms (redirection depuis https://ai.google.dev/gemini-api/terms).
- Aucune clause d'indemnisation sur le contenu généré n'a été trouvée dans la page lue.

**Provenance**

- « Toutes les images générées incluent un filigrane SynthID. » Source : page de doc image-generation.
- C2PA : la page de doc principale n'en parle pas. Le guide développeur du 9 décembre 2026 écrit que toutes les images générées incluent « un filigrane SynthID et des Content Credentials C2PA ». La page du modèle Gemini 3.1 Flash Lite Image liste « SynthID watermarking (Always On) + C2PA » parmi ses capacités (https://aistudio.google.com/docs/models/gemini-3.1-flash-lite-image). Les pages des autres modèles n'ont pas été relues une à une : la présence de C2PA sur chaque modèle reste à vérifier sur un fichier réel.

### OpenAI (API Images, GPT Image 2.x)

**API et formats**

- Modèles cités dans le guide : `gpt-image-2`, `gpt-image-2.5-sunburst`, `gpt-image-2.5-flare`, `gpt-image-2.6-sunburst`, `gpt-image-2.6-flare`. La doc lue ne précise pas ce qui distingue les variantes « sunburst » et « flare ». Source : https://developers.openai.com/api/docs/guides/image-generation (redirection depuis platform.openai.com).
- Édition avec références : jusqu'à 16 images, par URL ou base64. Le guide indique moins de 50 Mo par image. Source : https://developers.openai.com/api/reference/resources/images/methods/edit.
- Sorties : 1024 × 1024, 1536 × 1024, 1024 × 1536, ou dimensions libres multiples de 16 jusqu'à 3840 × 2160 (au-delà de 2560 × 1440 : « expérimental ») ; PNG par défaut, JPEG, WebP ; fond transparent ; 1 à 10 images par requête.
- Appel synchrone, avec images partielles en diffusion. Le guide signale qu'une vérification de l'organisation peut être exigée avant d'utiliser les modèles GPT Image.

**Fidélité documentée**

- Pour la famille GPT Image 2 : « le modèle traite chaque image d'entrée en haute fidélité automatiquement » ; le paramètre `input_fidelity` des anciens modèles ne se règle plus.
- Limites reconnues par le guide : le modèle « peut parfois avoir du mal à maintenir la cohérence visuelle de personnages récurrents ou d'éléments de marque », peut peiner sur le placement précis des éléments et sur le texte. Le masque est une indication que le modèle « peut ne pas suivre exactement ».

**Délais**

- « Les prompts complexes peuvent prendre jusqu'à 2 minutes. » Le JPEG est indiqué comme plus rapide que le PNG ; la qualité `low` sert aux brouillons rapides.

**Coût**

- Famille GPT Image 2.x : 30 $ par million de jetons d'image en sortie, 8 $ par million en entrée image, 5 $ en entrée texte ; lot à moitié prix. Source : https://developers.openai.com/api/docs/pricing.
- Le coût par image des modèles 2.5 et 2.6 n'est donné que par un calculateur interactif, non lisible ici. Repère publié pour `gpt-image-2` en 1024 × 1024 : 0,006 $ (qualité basse), 0,053 $ (moyenne), 0,211 $ (haute).
- Les images de référence s'ajoutent en jetons d'entrée ; le guide prévient que ces jetons « peuvent être plus élevés » avec des références.

**Droits**

- Accord de services, en vigueur au 1er janvier 2026 : le client « conserve tous les droits de propriété sur l'Entrée » et « possède toute la Sortie » (4.1). OpenAI n'utilise pas le contenu du client pour développer ou améliorer ses services sauf accord explicite (4.2). Le client garantit ses droits sur les entrées (4.3). La sortie peut ne pas être unique (4.4). L'indemnisation (13.1) vise les réclamations selon lesquelles les services enfreignent un droit de tiers et exclut le contenu du client. Source : https://openai.com/policies/services-agreement/.

**Provenance**

- Les images générées par l'API portent des Content Credentials C2PA et un filigrane SynthID, à l'exception de modèles en fin de vie (`gpt-image-1`, `gpt-image-1.5`) d'après la synthèse de l'article d'aide OpenAI. Le guide développeur précise que modifier, convertir ou partager un fichier peut retirer ses métadonnées, alors que le filigrane « peut survivre à certaines transformations ». Une API de vérification existe : `POST /v1/content_provenance_checks`. Sources : https://developers.openai.com/api/docs/guides/content-provenance et https://help.openai.com/en/articles/8912793-c2pa-in-chatgpt-images (ce second article n'a été lu que par un résumé de recherche).

### Black Forest Labs (API FLUX)

**API et formats**

- Modèles d'image cités : FLUX 3 Image, FLUX 3 Image Klein, FLUX 3.1 Image, FLUX.2 [max], [pro], [flex], [klein], et FLUX.1 Kontext, pour lequel la doc recommande désormais FLUX.2. Source : https://docs.bfl.ai/llms.txt.
- Références : FLUX 3 Image accepte 1 à 10 images, en URL ou base64, de 256 × 256 px à 16 Mpx. FLUX 3.1 Image : jusqu'à 10. FLUX.2 : jusqu'à 8 par API. Sources : https://docs.bfl.ml/guides/prompting_editing_multi_reference.md, https://docs.bfl.ml/flux_3_1/flux31_image_edit.md, https://docs.bfl.ml/flux_2/flux2_image_editing.md.
- Appel asynchrone avec URL d'interrogation ou webhook. Les images générées expirent au bout de 10 minutes ; les URL de livraison n'ont pas de CORS et ne doivent pas être servies aux utilisateurs finaux. Simultanéité : 24 requêtes pour la plupart des points d'accès. Points d'accès régionaux `api.eu.bfl.ai` et `api.us.bfl.ai`. Source : https://docs.bfl.ml/api_integration/integration_guidelines.md.

**Fidélité documentée**

- Le guide multi-références définit un rôle « Product : un objet dont on veut garder la forme, la couleur et l'étiquette », avec un exemple de bouteille « étiquette face à l'objectif ».
- Limites reconnues : « le placement est une indication forte, pas une contrainte dure » ; un élément peut déborder de sa zone.
- FLUX 3.1 Image : dans un masque, le noir est « verrouillé à l'identique au pixel » sur la première image. Cela garantit les pixels d'une photo existante hors de la zone modifiée, pas la reproduction du produit dans une scène nouvelle.
- Aucune garantie ni mesure sur les logos ou le texte imprimé.

**Délais**

- Aucun temps de génération publié dans les pages lues.

**Coût**

- 1 crédit = 0,01 $. FLUX 3 Image : 0,041 $ (768 × 768), 0,048 $ (1K), 0,07 $ (1,5K), 0,10 $ (2K), 0,607 $ (4K), références et prompts inclus. FLUX 3 Image Klein : 0,009 $ (1K), 0,014 $ (2K).
- FLUX.2, au mégapixel : [pro] 0,03 $ le premier, 0,015 $ les suivants et 0,015 $ par mégapixel de référence ; [max] 0,07 $, 0,03 $, 0,03 $ ; [flex] 0,05 $ partout. Chaque référence compte pour 1 Mpx. Exemple : FLUX.2 [pro], sortie de 1 Mpx avec une référence, 0,045 $.
- Source : https://bfl.ai/pricing. Le prix de FLUX 3.1 Image et de Kontext n'a pas été relevé.

**Droits**

- Conditions développeur pour l'Union européenne, révisées le 26 août 2026, cocontractant BFL GmbH (Fribourg-en-Brisgau) : l'utilisateur possède « tout droit, titre et intérêt » sur la Sortie (3(b)) ; lui et ses utilisateurs finaux peuvent l'utiliser « à des fins personnelles ou commerciales » (4(b)). L'utilisateur garantit ses droits sur les entrées (3(a)). Source : https://bfl.ai/legal/eu-developer-terms-of-service. Version hors UE, mise à jour le 4 août 2026 : https://bfl.ai/legal/developer-terms-of-service.
- Entraînement : les conditions lues ne disent pas explicitement si BFL s'entraîne sur les entrées et sorties. Elles attribuent à BFL la propriété des « jeux de données » créés à partir de l'usage du service (4(a)(v)). La politique de confidentialité n'a pas été lue.
- L'aide de BFL confirme que toute image générée par l'API inclut les droits d'usage commercial, sans redevance supplémentaire. Source : https://help.bfl.ai/articles/4375863104-can-i-use-the-api-for-a-commercial-application.

**Provenance**

- BFL attache des Content Credentials C2PA signés aux images de l'API « sur tous les points d'accès FLUX qui renvoient une image finale ». Le manifeste indique la génération par IA, BFL comme générateur, l'horodatage UTC, le nom et la version du modèle, et une empreinte liant le manifeste au fichier. Il ne contient ni prompt, ni clé, ni identifiant de compte. Limites citées : un manifeste intégré peut être retiré ; une modification après signature rompt le lien. Source : https://help.bfl.ai/articles/3705384267-c2pa-in-flux-generated-images (page sans date absolue).
- Les conditions (6(i)) interdisent de retirer, désactiver ou altérer les Content Credentials, et de présenter une sortie comme dépourvue de métadonnées de provenance ou comme faite par un humain. Conséquence à étudier pour le produit : un recadrage, une conversion ou un passage par un outil d'assemblage qui supprimerait le manifeste.
- La page de doc sur le filigrane invisible de BFL n'a pas pu être lue (HTTP 404).

## Compromis observables

- **Un contrat ou plusieurs.** Runway donne accès à ses modèles et à des modèles Google, OpenAI et autres par une seule API et une seule facture. Les conditions de Runway s'appliquent alors, dont la licence d'entraînement sur les entrées et sorties, et la provenance des fichiers issus de modèles tiers n'est pas documentée. Passer directement par Google, OpenAI ou BFL donne des conditions plus nettes sur l'entraînement et la provenance, au prix d'un connecteur par fournisseur.
- **Nombre de références.** Runway `gen4_image` s'arrête à 3 ; les autres vont de 8 à 16. Plusieurs angles du même produit et un logo séparé tiennent difficilement dans 3 références.
- **Données du marchand.** Les photos produit envoyées à Runway peuvent servir à l'entraînement selon ses conditions générales. OpenAI et Google (services payants) écrivent l'inverse. BFL ne le précise pas dans les conditions lues.
- **Provenance exploitable.** OpenAI et BFL documentent le contenu du manifeste C2PA côté API ; OpenAI fournit une API de vérification. Google documente SynthID, C2PA seulement par billet. Runway ne documente rien côté API. Dans tous les cas, les métadonnées se perdent à la conversion : le registre de provenance exigé par le cahier produit (sources, fournisseur, paramètres, coût, versions, droits) doit être tenu par le produit lui-même, sans dépendre du fichier.
- **Intégration.** Runway et BFL sont asynchrones avec des URL de résultat à durée courte (24 à 48 h, 10 minutes) : le produit doit télécharger et stocker. Google et OpenAI répondent dans la requête, avec des délais pouvant atteindre plusieurs minutes.
- **Prix facial.** Vers 1K avec une référence, les prix publiés vont d'environ 0,02 $ à 0,13 $ selon le modèle. L'écart de prix facial pèse moins que le taux d'images retenues, inconnu à ce stade.
- **Résidence et cadre européen.** BFL propose des conditions UE avec une société allemande et un point d'accès limité à l'UE. Google impose les services payants pour l'EEE. La localisation des traitements chez Runway n'est pas précisée dans les pages lues.

## Ce que la documentation ne permet pas de conclure

Ces points exigent un essai réel, donc une dépense à autoriser par le propriétaire. Aucun palier gratuit n'a été trouvé pour les modèles d'image de l'API Gemini ; pour Runway, OpenAI et BFL, l'existence d'un crédit d'essai gratuit par API n'a pas été vérifiée.

1. **Fidélité réelle au produit.** Aucun fournisseur ne publie de mesure sur la conservation d'une forme, d'un logo, d'un texte d'étiquette ou d'un emballage. Les formules (« haute fidélité », « précision répétable », rôle « product ») ne sont pas comparables entre elles.
2. **Coût par image retenue.** Il vaut prix par image divisé par le taux d'acceptation au contrôle de fidélité. Le taux d'acceptation est inconnu pour tous. Exemple de lecture : à 0,08 $ l'image et une image retenue sur quatre, le coût réel est de 0,32 $.
3. **Délais réels.** Runway et BFL ne publient aucun temps de génération d'image. Google et OpenAI ne donnent que des bornes hautes.
4. **Provenance dans le fichier reçu.** Présence et contenu du manifeste C2PA sur un fichier récupéré par l'API Runway, sur un modèle tiers servi par Runway, et sur une image de l'API Gemini. Survie du manifeste et du filigrane après les transformations du produit (redimensionnement, conversion, assemblage).
5. **Facturation des échecs.** Aucune page lue ne dit clairement si une génération refusée par la modération ou échouée est facturée.
6. **Marques et logos en entrée.** Aucune des conditions lues ne traite spécifiquement de l'envoi d'un logo ou d'un emballage de marque ; toutes renvoient à la garantie générale de l'utilisateur sur ses droits. Le comportement de la modération face à un logo de marque connu n'est pas documenté.
7. **Clauses à faire lire sur le texte complet.** Chez Runway : mention « Powered by Runway », interdiction liée aux produits concurrents, absence d'option de refus de l'entraînement hors contrat Entreprise. Chez BFL : politique de confidentialité et usage des données. Ces points relèvent d'une lecture juridique, pas de cette recherche.

Protocole d'essai possible, à décider ailleurs : un même jeu de quelques produits réels (un flacon avec étiquette, une boîte imprimée, un textile avec logo), les mêmes prompts, un nombre fixe d'images par modèle, un contrôle de fidélité noté sur forme, logo et texte, le relevé des temps et du coût, puis l'inspection des fichiers avec un vérificateur C2PA.

## Sources non lues ou incomplètes

- https://help.runwayml.com/hc/en-us/articles/18927776141715-Usage-rights : HTTP 403.
- https://docs.bfl.ml/api_integration/invisible_watermarking : HTTP 404.
- https://help.openai.com/en/articles/8912793-c2pa-in-chatgpt-images : connu par un résumé de recherche seulement.
- https://docs.bfl.ai/quick_start/pricing : les montants n'apparaissaient pas dans la page lue ; les prix viennent de https://bfl.ai/pricing.
- Pages longues lues par tranches : doc image de l'API Gemini, guide image d'OpenAI. Un passage peut avoir échappé à la lecture.
