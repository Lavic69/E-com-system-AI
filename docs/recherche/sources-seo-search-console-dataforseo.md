# Search Console et DataForSEO : données par marché, coûts et quotas

Recherche pour l'issue #9 (carte #3, lot S31 : audit déterministe d'une boutique, sans modèle de langage).
Toutes les sources ont été consultées le **11 décembre 2026**. Aucun compte n'a été créé et aucun appel d'API n'a été effectué : tout ce qui suit vient de la documentation et des pages de tarifs officielles, pas d'un essai. Les prix sont en dollars US, hors taxes.

## 1. Réponse courte

- **Search Console** est gratuite, limitée par des quotas, et ne décrit que la boutique elle-même. Elle ventile par pays, appareil et date, **mais pas par langue**. Les données finales arrivent en 2 à 3 jours. Elle exige une propriété Search Console sur laquelle l'utilisateur autorisé a un droit, et OAuth 2.0.
- **DataForSEO** est payante à l'usage (recharge minimale de 50 $, solde sans expiration, 1 $ d'essai). Pays et langue sont des paramètres de requête sur SERP, Keywords Data et Labs ; l'appareil n'existe que sur SERP et On-Page ; Backlinks n'a aucune dimension de marché.
- **Le mode de collecte ne change le prix que pour SERP et Google Ads.** SERP : file standard 0,0006 $, file prioritaire 0,0012 $, direct 0,002 $ par page de 10 résultats. Google Ads : 0,06 $ en file, 0,09 $ en direct, par tâche de 1 000 mots-clés au plus. Labs et Backlinks n'existent qu'en direct.
- **Vide, quota et refus se distinguent** dans les deux API, à condition de lire le bon champ : chez Google le `reason` de l'erreur (le statut HTTP 403 sert aux deux cas) ; chez DataForSEO le `status_code` de chaque tâche (40102 = aucun résultat, 40202/40209 = débit, 40203/40210/40200 = budget ou solde, 40100/40104/40204/40207 = accès).
- **Bac à sable** : DataForSEO en a un, gratuit, mais réservé aux comptes inscrits et il ne renvoie que des données factices. Search Console n'en a pas.

## 2. API Search Console

### 2.1 Coût, accès

| Point | Fait | Source |
|---|---|---|
| Coût | « All use of Google Search Console API is free of charge. » | [pricing] |
| Autorisation | OAuth 2.0 obligatoire, « No other authorization protocols are supported ». Chaque requête doit être autorisée par un utilisateur authentifié. | [gsc-auth] |
| Portées | `webmasters.readonly` (lecture) ou `webmasters` (lecture et écriture). La lecture suffit pour Search Analytics, URL Inspection et la lecture des sitemaps. | [gsc-auth], [gsc-query], [gsc-inspect] |
| Propriété | `sites.list` renvoie pour chaque propriété un `permissionLevel` : `siteOwner`, `siteFullUser`, `siteRestrictedUser`, `siteUnverifiedUser`. Format de `siteUrl` : `https://www.example.com/` (préfixe d'URL, barre finale obligatoire) ou `sc-domain:example.com` (domaine). | [gsc-sites], [gsc-inspect] |
| Bac à sable | Aucun n'est documenté. | non trouvé |

**Non vérifié :** l'usage d'un compte de service. La page d'autorisation de l'API ne le décrit pas ; elle ne cite les comptes de service que pour l'API des outils de test. La pratique courante (ajouter l'adresse du compte de service comme utilisateur de la propriété) n'a pas été retrouvée dans une source primaire. À confirmer par un essai avant de fonder la spec dessus ; le chemin documenté est le consentement OAuth du marchand.

**Non vérifié :** le niveau de permission minimal par méthode. La documentation liste les niveaux mais la page de chaque méthode ne dit pas lequel est requis. Un `siteUnverifiedUser` n'a vraisemblablement pas accès aux données ; à vérifier par essai.

### 2.2 Search Analytics (`searchanalytics.query`)

Source : [gsc-query], sauf mention contraire.

| Dimension demandée | Disponibilité |
|---|---|
| Pays | Oui. Dimension `country`, code ISO 3166-1 alpha-3 (`FRA`). Filtrable. |
| Langue | **Non.** Aucune dimension de langue. Seul le pays approche la notion de marché. |
| Appareil | Oui. Dimension `device` : `DESKTOP`, `MOBILE`, `TABLET`. |
| Date | Oui. Dimension `date` (jour) et `hour` (avec `dataState: hourly_all`). `startDate` et `endDate` inclus, au format `YYYY-MM-DD`, **en heure du Pacifique**. |
| Autres | `page`, `query`, `searchAppearance` ; filtre `brandedClassification`. `type` : `web` (défaut), `image`, `video`, `news`, `discover`, `googleNews`, `webMultimodal`. |

Mesures renvoyées : `clicks`, `impressions`, `ctr` (0 à 1), `position` (moyenne ; absente pour `discover` et `googleNews`).

Fraîcheur :

- « Data is typically available after 2-3 days » ([gsc-all-data]) ; même délai dans l'aide ([gsc-help-data]), qui ajoute jusqu'à une semaine pour un site nouvellement ajouté.
- `dataState` : `final` (défaut, données définitives), `all` (inclut les données récentes encore modifiables), `hourly_all` (détail horaire partiel).
- Avec `all` et un groupement par date, `metadata.first_incomplete_date` indique le premier jour incomplet. C'est le champ à conserver pour ne pas présenter un jour partiel comme définitif.
- Pour connaître la dernière date disponible : requête groupée par `date` sur les dix derniers jours ([gsc-all-data]).

Volume et pagination :

- `rowLimit` de 1 à 25 000 (défaut 1 000), `startRow` pour paginer ; on s'arrête quand une page revient avec zéro ligne ([gsc-all-data]).
- Plafond de 50 000 lignes par jour et par type de recherche, triées par clics ([gsc-all-data]).
- « The API … does not guarantee to return all data rows. » Grouper par page ou par requête peut faire tomber des lignes ([gsc-all-data]) ; les requêtes rares ou sensibles sont anonymisées et absentes ([gsc-help-data]).

**Vide n'est pas zéro :** les jours sans donnée sont omis de la réponse (« any days without data are omitted »), et un `startRow` au-delà de la fin renvoie un succès avec zéro ligne. Une réponse HTTP 200 sans `rows` signifie donc « aucune ligne exposée », ce qui recouvre trois cas indiscernables dans la réponse seule : aucune impression, données pas encore disponibles (moins de 2 à 3 jours), lignes écartées par l'anonymisation ou le plafond. L'audit doit garder l'absence comme absence et la qualifier par la date (comparaison avec la dernière date disponible).

**Non vérifié :** la profondeur d'historique (16 mois dans l'interface). Les pages consultées ne la mentionnent pas.

### 2.3 URL Inspection (`urlInspection.index.inspect`)

Sources : [gsc-inspect], [gsc-inspect-result].

- Entrée : `inspectionUrl`, `siteUrl`, `languageCode` facultatif (BCP-47, défaut `en-US`). Ce code ne traduit que les messages ; ce n'est pas une dimension de marché.
- Renvoie l'état de la version **indexée** ; l'API ne teste pas l'URL en direct.
- Champs utiles à un audit : `verdict` (`PASS`, `FAIL`, `NEUTRAL`, `VERDICT_UNSPECIFIED` ; `PARTIAL` n'est plus utilisé), `coverageState`, `robotsTxtState`, `indexingState`, `pageFetchState`, `lastCrawlTime`, `googleCanonical`, `userCanonical`, `crawledAs` (`DESKTOP` ou `MOBILE`), `sitemap[]`, `referringUrls[]`, `richResultsResult`.
- Champs absents à ne pas lire comme négatifs : `googleCanonical` absent si non indexée, `crawledAs` absent si l'exploration a échoué, `richResultsResult` absent si aucun résultat enrichi. `mobileUsabilityResult` est déprécié.
- Fraîcheur : celle de la dernière exploration, portée par `lastCrawlTime`. Aucune dimension pays, langue ou date.

### 2.4 Sitemaps

Source : [gsc-sitemaps].

- Méthodes `list`, `get`, `submit`, `delete`. Les deux dernières demandent la portée d'écriture ; un audit n'en a pas besoin.
- Champs : `path`, `lastSubmitted`, `lastDownloaded`, `isPending` (pas encore traité), `isSitemapsIndex`, `type`, `warnings`, `errors`, `contents[].type`, `contents[].submitted`.
- `contents[].indexed` est déprécié (« do not use ») : l'API ne donne plus le nombre d'URL indexées par sitemap. L'indexation se mesure URL par URL via l'inspection, sous son quota.

### 2.5 Quotas

Source : [gsc-limits].

| Ressource | Par site | Par utilisateur | Par projet |
|---|---|---|---|
| Search Analytics (débit) | 1 200 requêtes/min | 1 200 requêtes/min | 40 000 requêtes/min, 30 000 000/jour |
| Search Analytics (charge) | quota de charge court terme (fenêtres de 10 min) et long terme (1 jour), **sans valeur publiée** | | |
| URL Inspection | **2 000/jour**, 600/min | | 15 000/min, 10 000 000/jour |
| Autres ressources (sites, sitemaps) | | 20 requêtes/s, 200/min | 100 000 000/jour |

Conséquences pour l'audit :

- Le quota contraignant est l'inspection : 2 000 URL par jour et par propriété. Un catalogue plus grand demande un échantillonnage ou un étalement sur plusieurs jours.
- La charge Search Analytics croît avec la plage de dates et avec le groupement ou filtre par `page` et `query` (les deux ensemble coûtent le plus). Après un dépassement court terme, Google demande d'attendre 15 minutes.
- Le quota par projet est partagé entre toutes les boutiques qui passent par le même projet Google Cloud.

### 2.6 Erreurs : distinguer vide, quota et refus

Source : [gsc-errors]. La page de quotas ne donne pas le statut HTTP d'un dépassement ; le tableau générique des erreurs de l'API le fait.

| Cas | Signal |
|---|---|
| Vide | HTTP 200, `rows` absent ou vide. |
| Quota ou débit | HTTP 429 `rateLimitExceeded` ; HTTP 403 avec `reason` parmi `quotaExceeded`, `dailyLimitExceeded`, `rateLimitExceeded`, `userRateLimitExceeded`, `concurrentLimitExceeded`, `servingLimitExceeded`, `limitExceeded`. |
| Refus | HTTP 401 (`authError`, `expired`, `required`, `unauthorized`) ; HTTP 403 avec `reason` parmi `forbidden`, `insufficientPermissions`, `accessNotConfigured`, `accountDisabled`. |
| Requête invalide | HTTP 400 (`invalidParameter`, `badRequest`, `required`…). |
| Panne | HTTP 500 `internalError`, 503 `backendError`. |

Le statut 403 couvre à la fois le quota et le refus : il faut lire `error.errors[].reason`, pas seulement le code HTTP.

**Non vérifié :** quel `reason` exact renvoie chaque quota de Search Console (charge, inspection journalière). Le tableau est générique ; le connecteur doit classer par famille de `reason` et journaliser les valeurs inconnues.

## 3. DataForSEO

### 3.1 Compte, facturation, bac à sable

| Point | Fait | Source |
|---|---|---|
| Modèle | Paiement à l'usage, sans abonnement. Recharge minimale de 50 $. Le solde n'expire pas. | [dfs-pricing] |
| Essai | 1 $ de crédit à la création du compte. | [dfs-pricing] |
| Authentification | HTTP Basic uniquement, avec un identifiant et un mot de passe d'API générés dans le tableau de bord. Secret à garder côté serveur. | [dfs-auth] |
| Bac à sable | `https://sandbox.dataforseo.com/v3/…`, même structure de réponse, gratuit, **réservé aux utilisateurs inscrits** (identifiants du compte), **données factices et génériques**. | [dfs-sandbox] |
| Hausse récente | Le 1er juillet 2026 : +20 % sur Backlinks, Labs, On-Page et la plupart de Keywords Data ; fin de l'engagement mensuel de 100 $ sur Backlinks. | [dfs-update] |

Le bac à sable valide la forme des réponses et le traitement des erreurs, pas la qualité des données d'un marché. Il demande de créer un compte, ce que cette recherche n'a pas fait.

Les exemples de réponse de la documentation portent parfois l'ancien tarif (0,05 $ dans l'exemple Google Ads, pour 0,06 $ sur la page de tarifs). Le champ `cost` de chaque réponse est la valeur à tracer.

### 3.2 Débit et limites

Sources : [dfs-limits], pages d'endpoints.

- Limite générale : 10 000 appels par minute ; 100 tâches au plus par POST en file (erreur 40006 au-delà) ; une seule tâche par appel direct.
- 30 requêtes simultanées au plus pour Labs, Backlinks et On-Page.
- Google Ads en direct : 12 requêtes par minute par compte. `tasks_ready` : 20 par minute (les rappels `pingback_url` ou `postback_url` sont recommandés). Données du compte : 6 par minute.
- La page du bac à sable annonce les mêmes limites qu'en production.

### 3.3 Modules : dimensions, fraîcheur, modes, coûts

| Module | Pays | Langue | Appareil | Date et fraîcheur | Modes | Coût |
|---|---|---|---|---|---|---|
| **SERP** Google Organic | Obligatoire (`location_code`, `location_name` ou coordonnées) | Obligatoire (`language_code` ou `language_name`) | `device` : `desktop` (défaut) ou `mobile` ; `os` | Collecte à la demande ; `datetime` du résultat en UTC | File standard, file prioritaire, direct | Par page de 10 résultats : **0,0006 $** standard (environ 5 min en moyenne, cible 45 min), **0,0012 $** prioritaire (jusqu'à 1 min), **0,002 $** direct (jusqu'à 6 s) |
| **Keywords Data** Google Ads (volume de recherche) | Facultatif ; omis = monde entier | Facultatif | Aucun paramètre d'appareil relevé | Mensuel, 12 mois par défaut, 4 ans d'historique. Google met à jour vers le milieu du mois ; l'endpoint gratuit `status` donne `actual_data` et `date_update` | File standard, direct | Par tâche (1 à 1 000 mots-clés, même prix) : **0,06 $** en file (1 à 3 h), **0,09 $** en direct (environ 7 s) |
| **DataForSEO Labs** Google | Facultatif sur `ranked_keywords`, obligatoire sur `bulk_keyword_difficulty` ; niveau pays uniquement | Idem | Aucun paramètre d'appareil relevé | Base propre à DataForSEO, « updated weekly » pour `ranked_keywords` ; date de mise à jour via l'endpoint `status` | Direct uniquement | **0,012 $ par tâche + 0,00012 $ par ligne** ; endpoints historiques 0,12 $ + 0,0012 $ ; `include_clickstream_data` double le prix |
| **On-Page** | Sans objet (exploration du site) | En-tête `accept_language` | `browser_preset` : `desktop`, `mobile`, `tablet` (avec rendu) | Exploration à la demande | File (exploration de site) ; direct pour Instant Pages | **0,00015 $ par page** ; +0,0003 $ ressources ; +0,00135 $ JavaScript ; +0,00495 $ rendu navigateur (inclut les deux précédents) ; +0,00015 $ analyse du contenu ; +0,00015 $ densité de mots-clés ; Lighthouse à partir de 0,005 $ par page |
| **Backlinks** | Aucune dimension en entrée ; pays seulement dans la réponse (`info.country`, `referring_links_countries`) | Aucune | Aucun | Index propre ; `first_seen`, `lost_date` en UTC ; rythme d'exploration non publié | Direct uniquement | **0,024 $ par requête + 0,000036 $ par ligne** (1 000 lignes au plus par requête) ; endpoints `bulk_*` jusqu'à 1 000 cibles par requête |

Sources : [dfs-serp-price], [dfs-serp-post], [dfs-serp-get], [dfs-ads-price], [dfs-ads-post], [dfs-ads-status], [dfs-labs-price], [dfs-labs-ranked], [dfs-labs-kd], [dfs-labs-loc], [dfs-onpage-price], [dfs-onpage-post], [dfs-bl-price], [dfs-bl-summary].

Règles de facturation à connaître :

- **SERP.** Pays, langue, appareil et format (`regular`, `advanced`, `html`) ne changent pas le prix. `depth` vaut 10 par défaut (700 au plus) ; chaque tranche de 10 résultats supplémentaire coûte un prix de base, arrondi à la dizaine supérieure, avec remboursement si moins de résultats existent. Un opérateur de recherche (`site:`, `intitle:`…) multiplie le prix par 5. `calculate_rectangles`, `load_async_ai_overview` et `resolve_poisoned_results` ajoutent chacun un prix de base. La récupération des résultats d'une tâche en file est gratuite pendant 30 jours.
- **Google Ads.** Facturé à la pose de la tâche, quel que soit le nombre de mots-clés renvoyés. Les deux modes renvoient les mêmes données. Regrouper 1 000 mots-clés par tâche est le levier de coût principal. Limites : 80 caractères et 10 mots par mot-clé. Les catégories restreintes ne renvoient aucune donnée.
- **Labs.** Une tâche et ses lignes sont facturées à chaque requête. `limit` vaut 100 par défaut, 1 000 au plus. La liste des pays et langues couverts est gratuite ([dfs-labs-loc]) ; l'exemple de la documentation est partiel et **la couverture France/français n'a pas été confirmée sur la page** : à lire dans le CSV ou par l'appel gratuit.
- **On-Page.** `target` et `max_crawl_pages` sont obligatoires ; `max_crawl_pages` borne donc le coût d'une exploration. Agent utilisateur par défaut `Mozilla/5.0 (compatible; RSiteAuditor)`, modifiable. La page de tarifs se contredit sur l'unité d'Instant Pages (par tâche dans le tableau, par page dans la FAQ).
- **Backlinks.** Le résumé d'une cible renvoie une ligne : 0,024036 $.

Ordres de grandeur (calculés à partir des tarifs ci-dessus, pas mesurés) :

| Collecte | Calcul | Coût |
|---|---|---|
| 100 mots-clés × 1 pays × 2 appareils, première page, file standard | 200 × 0,0006 | 0,12 $ |
| La même en direct | 200 × 0,002 | 0,40 $ |
| Volumes de 1 000 mots-clés, 1 pays, file | 1 tâche | 0,06 $ |
| Mots-clés positionnés d'un domaine, 1 000 lignes | 0,012 + 1 000 × 0,00012 | 0,132 $ |
| Exploration de 1 000 pages sans rendu | 1 000 × 0,00015 | 0,15 $ |
| La même avec rendu navigateur | 1 000 × 0,0051 | 5,10 $ |
| Résumé de backlinks de la boutique et de 5 concurrents | 6 × 0,024036 | 0,144 $ |

### 3.4 Erreurs : distinguer vide, quota et refus

Source : [dfs-errors]. Les codes sont des `status_code` propres à DataForSEO, présents au niveau de la réponse et de chaque tâche ; c'est celui de la tâche qu'il faut classer.

| Cas | Codes |
|---|---|
| Succès | 20000 « ok », 20100 « task created » |
| En cours (file) | 40601 « task handed », 40602 « task in queue » |
| **Vide** | **40102 « no search results »** ; 40106 résultats partiels |
| **Quota, débit** | 40202 limite par minute ; 40209 trop de requêtes simultanées ; 40205 et 40206 tâches en double (heure, jour) ; 40006 plus de 100 tâches |
| **Budget, solde** | 40203 « the cost limit has been exceeded » (plafond journalier réglable dans le tableau de bord) ; 40210 solde insuffisant ; 40200 paiement requis |
| **Refus** | 40100 non autorisé ; 40104 compte à vérifier ; 40204 accès refusé (abonnement) ; 40207 IP hors liste ; 40201 compte suspendu |
| Requête invalide | 40501 champ invalide ; 40502, 40503, 40506 ; 40507 paramètre non pris en charge ; 40402 chemin invalide |
| Résultat perdu | 40401 tâche introuvable ; 40403 « results expired » (au-delà de 30 jours) ; 40105 tâche supprimée |
| Panne, à retenter | 40101 erreur du moteur ; 40103 échec d'exécution, à reposer ; 50000, 50401 ; 50301 service tiers indisponible ; 50303 mise à jour en cours |

Points d'attention :

- Le plafond de coût côté DataForSEO (40203) est un second garde-fou ; il ne remplace pas le budget tenu par le connecteur.
- Une ligne peut exister avec une mesure `null`. La documentation Labs écrit « if there is no data, then the value is `null` » pour certains champs ; `null` doit rester « inconnu », jamais zéro.
- Les volumes Google Ads et les difficultés Labs sont des estimations du fournisseur et doivent rester étiquetées comme telles (cahier produit, section 6).

**Non vérifié :** la forme exacte d'une réponse sans résultat par endpoint (`items` nul, tableau vide, `total_count` à 0) ; la valeur renvoyée pour un mot-clé sans volume Google Ads ; la correspondance entre le statut HTTP et le `status_code` interne ; la présence d'en-têtes de limite de débit. Les pages d'endpoints sont longues et n'ont été lues qu'en partie ; ces points se lèvent dans le bac à sable ou par un premier essai autorisé.

## 4. Ce que cela implique pour S31

Constats tirés des faits ci-dessus ; les décisions restent à prendre dans la spec.

1. **La langue ne vient pas de Search Console.** Un marché « pays + langue » ne peut y être observé que par le pays, éventuellement croisé avec un filtre de `page` sur les préfixes d'URL de langue de la boutique. DataForSEO prend le couple pays et langue en entrée.
2. **Les deux sources ne se recoupent pas sur l'appareil.** Search Console distingue ordinateur, mobile et tablette ; SERP distingue ordinateur et mobile ; Labs, Google Ads et Backlinks ne distinguent rien. Chaque mesure doit porter les dimensions réellement disponibles, sans compléter les autres.
3. **Trois horloges.** Search Console en heure du Pacifique avec 2 à 3 jours de délai ; SERP à l'instant de la collecte (UTC) ; Google Ads au mois, Labs à la semaine. La date de collecte et la période couverte sont deux champs distincts.
4. **Le mode en file est le défaut naturel d'un audit.** Il coûte 3,3 fois moins que le direct pour SERP et 1,5 fois moins pour Google Ads, et un audit n'a pas besoin de réponse en secondes. Il impose un traitement asynchrone (tâche posée, puis résultat récupéré ou reçu par rappel) et la conservation des identifiants de tâche pendant 30 jours.
5. **Essai réel.** Le bac à sable DataForSEO est gratuit mais demande un compte et renvoie des données factices ; un essai sur données réelles consomme le crédit de 1 $ puis exige une recharge de 50 $, donc une autorisation de dépense. Search Console est gratuite mais demande une propriété réelle et un consentement OAuth.

## 5. Incertitudes

- Compte de service pour Search Console : non documenté dans les sources primaires lues.
- Niveau de permission minimal par méthode Search Console et `reason` exact de chaque quota : non documentés.
- Valeurs des quotas de charge Search Analytics : non publiées par Google.
- Profondeur d'historique Search Console (16 mois) : non retrouvée dans les pages lues.
- Paramètre d'appareil dans Labs et Google Ads : aucun relevé, mais les pages n'ont été lues qu'en partie.
- Couverture France/français dans Labs : à confirmer par l'endpoint gratuit des pays et langues.
- Formes exactes des réponses vides DataForSEO : voir 3.4.
- Les tarifs DataForSEO ont changé le 1er juillet 2026 et peuvent encore changer ; le champ `cost` renvoyé par l'API fait foi.
- Les pages ont été lues au travers d'un outil d'extraction ; les citations entre guillemets sont celles qu'il a restituées.

## 6. Sources

Toutes consultées le 11 décembre 2026.

Google :

- [pricing] https://developers.google.com/webmaster-tools/pricing
- [gsc-limits] https://developers.google.com/webmaster-tools/limits
- [gsc-auth] https://developers.google.com/webmaster-tools/v1/how-tos/authorizing
- [gsc-query] https://developers.google.com/webmaster-tools/v1/searchanalytics/query
- [gsc-all-data] https://developers.google.com/webmaster-tools/v1/how-tos/all-your-data
- [gsc-inspect] https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect
- [gsc-inspect-result] https://developers.google.com/webmaster-tools/v1/urlInspection.index/UrlInspectionResult
- [gsc-sitemaps] https://developers.google.com/webmaster-tools/v1/sitemaps
- [gsc-sites] https://developers.google.com/webmaster-tools/v1/sites
- [gsc-errors] https://developers.google.com/webmaster-tools/v1/errors
- [gsc-help-data] https://support.google.com/webmasters/answer/96568?hl=en

DataForSEO :

- [dfs-pricing] https://dataforseo.com/pricing
- [dfs-update] https://dataforseo.com/update/pricing-update-in-dataforseo-apis
- [dfs-auth] https://docs.dataforseo.com/v3/auth/
- [dfs-sandbox] https://docs.dataforseo.com/v3/appendix/sandbox/
- [dfs-errors] https://docs.dataforseo.com/v3/appendix/errors/
- [dfs-limits] https://dataforseo.com/help-center/rate-limits-and-request-limits
- [dfs-serp-price] https://dataforseo.com/pricing/google-serp/google-organic-serp-api
- [dfs-serp-post] https://docs.dataforseo.com/v3/serp/google/organic/task_post/
- [dfs-serp-get] https://docs.dataforseo.com/v3/serp/google/organic/task_get/advanced/
- [dfs-ads-price] https://dataforseo.com/pricing/keywords-data/google-ads
- [dfs-ads-post] https://docs.dataforseo.com/v3/keywords_data/google_ads/search_volume/task_post/
- [dfs-ads-status] https://docs.dataforseo.com/v3/keywords_data/google_ads/status/
- [dfs-labs-price] https://dataforseo.com/pricing/dataforseo-labs/dataforseo-google-api
- [dfs-labs-ranked] https://docs.dataforseo.com/v3/dataforseo_labs/google/ranked_keywords/live/
- [dfs-labs-kd] https://docs.dataforseo.com/v3/dataforseo_labs/google/bulk_keyword_difficulty/live/
- [dfs-labs-loc] https://docs.dataforseo.com/v3/dataforseo_labs/locations_and_languages/
- [dfs-onpage-price] https://dataforseo.com/pricing/on-page/onpage-api
- [dfs-onpage-post] https://docs.dataforseo.com/v3/on_page/task_post/
- [dfs-bl-price] https://dataforseo.com/pricing/backlinks/backlinks
- [dfs-bl-summary] https://docs.dataforseo.com/v3/backlinks/summary/live/
