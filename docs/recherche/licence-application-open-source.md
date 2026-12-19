# Que publier, et sous quelle licence, pour distribuer une application open source qui embarque le moteur Vendure ?

Recherche du 19 décembre 2026 pour le ticket [#32](https://github.com/Lavic69/E-com-system-AI/issues/32) de la carte [#31](https://github.com/Lavic69/E-com-system-AI/issues/31). Elle prolonge la section 3 de `docs/recherche/marque-vendure-administration.md` (branche `research/marque-vendure-administration`), écrite pour le Dashboard de Vendure, et l'étend à une application de bureau téléchargée par des marchands.

**Ce document ne vaut pas conseil juridique.** Il rapporte ce que disent les textes, signale ce qu'ils ne tranchent pas et liste ce qu'un juriste doit confirmer avant de publier.

## Réponse courte

**Le modèle tient.** Aucun texte lu n'empêche de distribuer une application entièrement open source qui contient Vendure, et la licence de Vendure le permet sans accord préalable. Trois des quatre protections visées s'obtiennent, chacune avec ses conditions. La quatrième, la vente d'exceptions, existe, mais elle est plus étroite pour les plugins que pour le reste.

1. **Distribuer oblige à donner le code source de tout ce que le marchand reçoit.** Le moteur Vendure dans sa version exacte, nos plugins, et les scripts qui construisent et lancent l'ensemble. Le lien vers ce code doit se trouver à côté du bouton de téléchargement, et le code doit rester disponible aussi longtemps que l'application est proposée. Le téléchargement contient aussi le texte de la licence et les mentions de copyright de Vendure.
2. **Nos plugins livrés avec le moteur doivent porter une licence compatible avec la GPLv3.** L'exception que Vendure accorde aux plugins ne vaut que pour ceux qui sont distribués à part. L'application, la ligne de commande et le site de vente parlent au moteur par son API : ce sont, selon la lecture la plus courante, des programmes séparés, dont la licence est libre.
3. **L'AGPLv3 est possible sur toutes nos parties.** Elle ajoute une seule chose à la GPLv3 : celui qui fait tourner une version modifiée comme service en ligne doit en donner le code à ses utilisateurs. Elle n'interdit à personne d'héberger. Elle s'applique aussi au marchand qui retouche le code de sa boutique, ce qui demande un choix (section 2).
4. **Le copyleft empêche de refermer le code distribué.** Seule l'AGPLv3 l'empêche aussi chez un hébergeur.
5. **Le nom ne se protège que par une marque enregistrée.** La licence ne donne aucun droit sur le nom, mais elle ne le protège pas non plus. Le nom n'est pas encore choisi : cette protection reste à construire, et elle a un coût.
6. **L'hébergement officiel ne peut pas être réservé par la licence.** Une clause de ce genre ferait sortir le projet de l'open source et serait contraire à la licence de Vendure. « Officiel » repose donc sur la marque, le nom de domaine et le réglage par défaut de l'application.
7. **La vente d'exceptions suppose de détenir tous les droits sur nos parties.** Il faut un accord signé par chaque contributeur extérieur avant sa première contribution. Une exception vendue par le propriétaire ne libère jamais l'acheteur de la licence de Vendure sur le moteur.
8. **Aucun texte n'oblige à afficher le nom Vendure sur un écran de travail.** Il doit figurer dans les mentions légales livrées avec l'application. Une page « Licences » dans la fenêtre « À propos » est l'usage, et le nom y apparaît parmi des centaines d'autres composants.
9. **Sur Mac, le téléchargement direct signé et notarisé est compatible avec la GPLv3. Le Mac App Store est à écarter** tant que Vendure n'a pas donné un accord écrit.
10. **Ce qu'on avait dit d'Odoo est juste sur deux points et faux sur le troisième.** Odoo Community est bien en LGPLv3 et Odoo Enterprise est bien propriétaire. L'accord des contributeurs n'est pas une cession : Odoo l'écrit lui-même, c'est une licence.
11. **Le dépôt public sans licence est aujourd'hui « tous droits réservés ».** Personne ne peut légalement réutiliser le code, alors que le README annonce un projet open source.

Trois points demandent un juriste avant publication : le statut de la coque qui lance le moteur, la forme de l'accord des contributeurs en droit français, et la part du code écrite avec un assistant IA, dont la protection par le droit d'auteur n'est pas acquise.

## Mots utilisés

- **Licence** : le texte par lequel l'auteur d'un logiciel dit ce que les autres ont le droit d'en faire.
- **Copyleft** : une licence qui autorise tout, à condition que les versions redistribuées restent sous la même licence, code source compris. La GPLv3 et l'AGPLv3 sont des licences copyleft.
- **Transmettre** (« convey » dans la GPL) : remettre une copie du logiciel à quelqu'un d'autre. Un téléchargement en est une. Utiliser un site par Internet n'en est pas une.
- **Code source** : la forme du logiciel que les développeurs écrivent et modifient. La forme livrée pour être exécutée s'appelle le « code objet ».
- **Œuvre dérivée, ou programme combiné** : un logiciel construit sur un autre au point de former un tout avec lui. Il hérite alors des conditions de la licence du premier.
- **Exception plugin** : une permission que Vendure ajoute à sa licence pour que certains plugins puissent porter une autre licence.
- **Accord de contribution** (souvent appelé CLA) : le document qu'un contributeur extérieur signe pour donner au projet des droits sur ce qu'il apporte.
- **Vente d'exceptions** : l'auteur publie son code sous copyleft pour tout le monde, et vend à part, à qui le demande, le droit de l'utiliser sous d'autres conditions.

## Méthode et niveaux de preuve

- Textes de licence lus en entier : GPLv3 (copie du dépôt de Vendure), AGPLv3 (gnu.org), `LICENSE.md`, exception plugin, FAQ de licence et accord de contribution de Vendure au tag `v3.8.0`.
- Paquets lus, en lecture seule : `@vendure/core`, `@vendure/common` et `@vendure/asset-server-plugin` 3.8.0, et le fichier de verrouillage des dépendances du dépôt.
- Notre code : `apps/commerce`, `apps/storefront`, `apps/dashboard`, `packages/contracts`, et l'historique Git.
- Pages lues le 19 décembre 2026 : FAQ GPL de la FSF, conditions d'Apple, GitHub, npm, textes de licence et pages légales d'Odoo, WordPress, WooCommerce, PrestaShop et Spree, règlement européen sur la marque, registre américain des marques.
- Rien n'a été lancé, modifié ni installé. Aucun message n'a été envoyé à Vendure ni à personne.

| Marque | Sens |
|---|---|
| **[licence]** | Texte de licence ou de contrat : GPLv3, AGPLv3, fichiers de licence de Vendure, conditions d'Apple et de GitHub |
| **[code]** | Lu dans notre dépôt ou dans un paquet installé |
| **[doc]** | Page publique d'un éditeur ou publication de la FSF |
| **[amont]** | Fichier du dépôt public d'un autre projet |
| **[loi]** | Texte de loi européen |
| **[registre]** | Registre officiel des marques |

Chaque section sépare trois degrés : **établi par un texte**, **lecture raisonnable mais non tranchée**, **avis de juriste**.

## 1. Ce que la GPLv3 impose quand on remet l'application à un marchand

**Établi par un texte**

- **[licence]** Remettre une copie à un tiers est une « transmission », et les conditions de la GPLv3 commencent là (sections 0 et 2). **[doc]** Vendure le dit avec ses mots : « Handing a build to someone else is distribution », et « Under GPLv3 you can, and whoever receives it is entitled to the source of the Vendure Framework packages in it » ([page Licensing](https://vendure.io/licensing)). Aucun accord de Vendure n'est requis pour distribuer sous GPLv3.
- **[code]** Le paquet `@vendure/core` 3.8.0 contient du JavaScript compilé (`dist/`) et aucun fichier TypeScript d'origine. Il ne contient pas non plus de fichier de licence : seul le champ `license` de son `package.json` indique `GPL-3.0-or-later`. Ce que nous livrerions est donc du « code objet » au sens de la licence, et la section 6 s'applique.
- **[licence]** **Quel code source.** Le « Corresponding Source » (section 1) : tout le code nécessaire pour produire, installer, faire tourner et modifier ce qui est livré, scripts compris. Concrètement : le code TypeScript de Vendure à la version exacte livrée, le code de nos plugins, et les scripts qui assemblent et démarrent l'ensemble. Les outils généraux utilisés tels quels n'en font pas partie, ni l'interpréteur qui exécute le code (ici Node.js), que la section 1 range parmi les « composants majeurs » exclus.
- **[doc]** La FAQ de la FSF précise que le code fourni doit correspondre exactement à la version livrée, ni plus ancienne ni plus récente ([`AnonFTPAndSendSources`](https://www.gnu.org/licenses/gpl-faq.html#AnonFTPAndSendSources)).
- **[licence]** **Comment.** Pour un téléchargement, la section 6(d) : offrir l'accès au code source « in the same way through the same place at no further charge ». Le code peut être sur un autre serveur, le nôtre ou celui d'un tiers, à condition de donner des indications claires « next to the object code ». Nous restons responsables de sa disponibilité quel que soit le serveur.
- **[doc]** **Combien de temps.** Aussi longtemps que nous proposons le téléchargement ([`SourceAndBinaryOnDifferentSites`](https://www.gnu.org/licenses/gpl-faq.html#SourceAndBinaryOnDifferentSites)). **[licence]** L'offre écrite valable trois ans de la section 6(b) concerne les produits physiques, pas un téléchargement.
- **[licence]** **Mentions à conserver** (section 4) : un avis de copyright approprié sur chaque copie, les avis qui disent que la GPLv3 et ses termes additionnels s'appliquent, les avis d'absence de garantie, et une copie de la licence remise « along with the Program ». Le paquet npm ne contenant pas ces fichiers, il faut les ajouter au téléchargement : le texte de la GPLv3, le `LICENSE.md` de Vendure (qui porte « Copyright (C) Vendure GmbH ») et son fichier d'exception plugin.
- **[licence]** **Signalement des modifications** (section 5) : une version modifiée porte un avis bien visible disant qu'elle a été modifiée, avec une date (a), et un avis disant qu'elle est sous GPLv3 (b). L'ensemble est sous GPLv3 pour quiconque en reçoit une copie, « regardless of how they are packaged » (c).
- **[licence]** **Mentions à l'écran** (section 5(d)) : une interface doit afficher des mentions légales seulement si le programme d'origine en affichait. La recherche précédente a établi que les interfaces de Vendure n'en affichent pas.
- **[licence]** **Information d'installation** (section 6) : elle n'est due que si le logiciel est remis dans un « produit d'utilisateur », ou spécialement pour lui, à l'occasion de la vente ou de la location de ce produit. **[doc]** La FSF résume : on ne doit remettre des clés de signature que si l'on a livré le logiciel dans un appareil dont le matériel vérifie la signature avant de fonctionner ([`GiveUpKeys`](https://www.gnu.org/licenses/gpl-faq.html#GiveUpKeys)).
- **[licence]** **Prix et restrictions.** On peut vendre des copies à n'importe quel prix (section 4). On ne peut ajouter aucune restriction ni redevance à l'exercice des droits donnés par la licence (section 10). Si une autre obligation contredit la licence, on ne peut plus distribuer du tout (section 12).
- **[licence]** **En cas d'erreur.** Une violation met fin aux droits, mais ils sont rétablis si l'on corrige dans les trente jours suivant le premier avis du titulaire (section 8).
- **[code]** **Les autres composants.** Le fichier de verrouillage compte 1 034 entrées, outils de développement compris : 841 sous licence MIT, 56 ISC, 37 Apache-2.0, une quinzaine en LGPL-3.0-or-later (toutes pour la bibliothèque de traitement d'images sharp/libvips), 14 en MPL-2.0 (un outil de compilation). Chacune de ces licences demande de garder son avis de copyright dans ce qu'on redistribue.

**Lecture raisonnable, non tranchée**

- Le moteur et nos plugins forment un seul programme combiné. **[code]** Nos plugins importent `@vendure/core`, étendent ses classes et tournent dans le même processus. **[doc]** La FSF tient pour un programme unique un programme et des plugins qui s'appellent mutuellement et partagent des structures de données ([`GPLPlugins`](https://www.gnu.org/licenses/gpl-faq.html#GPLPlugins)). L'avis de modification de la section 5(a) se satisfait alors par une ligne datée du type : « moteur Vendure 3.8.0 non modifié, combiné aux plugins de [nom du projet] ».
- Renvoyer au dépôt public de Vendure pour son code source est permis par la section 6(d). Comme nous en restons responsables, une copie de la version exacte dans un dépôt à nous est plus sûre.
- Le Mac du marchand lui appartient déjà et notre téléchargement ne fait pas partie de sa vente : l'information d'installation n'est pas due. Il reste à ne rien mettre dans l'application qui empêcherait de remplacer le moteur par une version modifiée.

**Avis de juriste**

- Rien de bloquant sur ce point. Faire relire la liste de ce qui sera publié avec chaque version.

**En pratique, à chaque version publiée :** un dépôt public contenant notre code et les scripts de construction, étiqueté au numéro de la version ; le code de Vendure à la version exacte ; un lien vers ces sources à côté du bouton de téléchargement ; dans l'application, un dossier de licences avec la GPLv3, les fichiers de licence de Vendure et les avis des autres composants.

## 2. La licence que chaque partie peut ou doit porter

### Partie par partie

| Partie | Lien avec le moteur | Statut | Licence |
|---|---|---|---|
| Plugins chargés par le moteur (`apps/commerce/src/plugins`) | Importent `@vendure/core`, tournent dans son processus | Programme combiné avec le moteur | GPLv3 ou compatible, dont l'AGPLv3, quand ils sont livrés avec lui |
| Fichiers de démarrage du moteur (`server.ts`, `worker.ts`, `migrate.ts`) | Importent `@vendure/core` | Même ensemble | Idem |
| Application : coque et interface | Parle au moteur par l'API GraphQL ; la coque le démarre | Programme séparé, sous réserve (voir plus bas) | Libre |
| Ligne de commande | Parle au moteur par l'API | Programme séparé | Libre |
| Site de vente (`apps/storefront`) | Parle au moteur par l'API ; aucune dépendance Vendure | Programme séparé | Libre |

**Établi par un texte**

- **[licence]** L'exception plugin de Vendure vise les plugins « distributed separately from Vendure Core (such as via a package repository) » et qui ne contiennent aucun code du moteur. À ceux-là, elle permet « terms of your choice ». Elle ajoute que la GPLv3 continue de s'appliquer pour le reste, par exemple aux modifications du moteur.
- **[doc]** Vendure le redit : « Plugins distributed separately from Vendure Framework, with no Framework source inside, can carry any licence » (page Licensing).
- **[licence]** Hors de cette exception, la section 5(c) de la GPLv3 s'applique : l'ensemble transmis est sous GPLv3 « and all its parts ». **[doc]** Un plugin qui forme un programme unique avec un programme sous GPL doit porter la GPL ou une licence compatible ([`GPLAndPlugins`](https://www.gnu.org/licenses/gpl-faq.html#GPLAndPlugins)).
- **[licence]** La section 5 de la GPLv3 définit l'« agrégat » : des œuvres séparées et indépendantes, simplement réunies sur un même support, ne sont pas atteintes par la licence de leur voisine.
- **[doc]** Pour tracer la limite, la FSF regarde le moyen de communication et ce qui est échangé. Des modules qui tournent liés dans le même espace mémoire forment presque sûrement un seul programme. Des programmes qui se parlent par des « pipes, sockets and command-line arguments » sont normalement séparés, sauf échange de structures internes complexes ([`MereAggregation`](https://www.gnu.org/licenses/gpl-faq.html#MereAggregation)). Un installateur et ce qu'il installe sont des œuvres séparées ([`GPLCompatInstaller`](https://www.gnu.org/licenses/gpl-faq.html#GPLCompatInstaller)).
- **[code]** `apps/storefront` ne déclare aucune dépendance et n'importe aucun paquet `@vendure`. Il interroge le moteur par une requête réseau vers `/shop-api` (`src/api.ts`).
- **[code]** `@vendure/common` est lui aussi en GPL-3.0-or-later. Deux de nos plugins l'importent aujourd'hui.

**Lecture raisonnable, non tranchée**

- Dans le même téléchargement que le moteur, nos plugins ne sont plus « distribués à part ». L'exception ne s'applique pas et ils doivent porter la GPLv3 ou une licence compatible. Le même code, publié à part, peut porter n'importe quelle licence : c'est la situation du dépôt public actuel.
- L'application, la ligne de commande et le site de vente restent des programmes séparés tant qu'ils remplissent deux conditions : ne parler au moteur que par son API publique, et ne contenir aucun paquet `@vendure/*` ni aucun code copié de Vendure. Importer `@vendure/common` pour gagner du temps suffirait à faire entrer une partie de Vendure dans l'interface.
- Si la ligne de commande charge le moteur dans son propre processus au lieu de passer par l'API, cette partie rejoint l'ensemble combiné.

**Avis de juriste**

- La coque fait plus qu'appeler une API : elle embarque le moteur, le démarre et ne sert à rien sans lui. Les scripts qui installent et lancent le moteur font partie du code source à fournir (section 1). Savoir si la coque entière forme un seul programme avec le moteur n'est pas tranché par les textes. La réponse ne change rien à la conformité si la coque est sous GPLv3 ou AGPLv3. Elle compte seulement pour la vente d'exceptions (section 3).
- Les types générés à partir du schéma de l'API. **[loi]** La directive européenne sur les programmes d'ordinateur ne protège pas les idées et principes à la base des interfaces (article 1, paragraphe 2), ce qui va dans le sens d'un programme séparé. À confirmer.

### L'AGPLv3 sur nos parties

**Établi par un texte**

- **[licence]** Les deux licences prévoient leur combinaison. GPLv3, section 13 : on peut combiner une œuvre sous GPLv3 avec une œuvre sous AGPLv3 et transmettre le tout ; la GPLv3 continue de régir sa partie, et l'exigence réseau de l'AGPLv3 s'applique « to the combination as such ». AGPLv3, section 13 : même permission dans l'autre sens.
- **[doc]** La FSF : « You can always link GPLv3-covered modules with AGPLv3-covered modules, and vice versa » ([`AGPLGPL`](https://www.gnu.org/licenses/gpl-faq.html#AGPLGPL)). **[licence]** La FAQ de licence de Vendure cite elle-même l'AGPLv3 comme licence compatible.
- **[licence]** Ce que l'AGPLv3 ajoute, section 13 : celui qui modifie le programme doit proposer à tous ceux qui l'utilisent à distance, par un réseau, de recevoir gratuitement le code source de sa version. Ce code inclut celui des parties sous GPLv3 combinées avec lui, donc le moteur tel qu'il le fait tourner ([`AGPLv3CorrespondingSource`](https://www.gnu.org/licenses/gpl-faq.html#AGPLv3CorrespondingSource)).
- **[licence] [doc]** Sous GPLv3 seule, faire tourner une version modifiée comme service n'entraîne aucune obligation ([`UnreleasedMods`](https://www.gnu.org/licenses/gpl-faq.html#UnreleasedMods)).

Face à un hébergeur concurrent, la différence tient en trois cas.

| Ce que fait le concurrent | Nos parties sous GPLv3 | Nos parties sous AGPLv3 |
|---|---|---|
| Héberge le logiciel sans le modifier | Permis, rien à publier | Permis, rien à publier |
| Héberge une version modifiée | Permis, peut garder ses modifications secrètes | Permis, doit donner le code de sa version à ses utilisateurs |
| Redistribue une version modifiée | Doit fournir le code | Doit fournir le code |

**Lecture raisonnable, non tranchée**

- L'AGPLv3 ne distingue pas le concurrent du client. Un marchand qui héberge lui-même sa boutique et fait modifier nos parties doit proposer le code de sa version aux visiteurs de sa boutique. Cela vaut pour le travail d'agence réalisé pour lui. Le propriétaire peut l'en dispenser par une exception, puisqu'il détient les droits : c'est un des usages de la vente d'exceptions.
- Si le site de vente et les thèmes sont sous AGPLv3, chaque marchand qui retouche le code de son thème est concerné. **[doc]** La FSF recommande elle-même des conditions permissives pour les gabarits de pages, parce qu'ils se mêlent aux contenus des utilisateurs ([`WMS`](https://www.gnu.org/licenses/gpl-faq.html#WMS)).
- Les contenus du marchand (produits, textes, images, réglages) ne sont pas le programme et ne sont pas touchés par la licence.

**Trois options**

| | A. GPLv3 partout | B. AGPLv3 partout | C. AGPLv3, sauf les thèmes |
|---|---|---|---|
| Licence | Celle de Vendure, de WordPress et de WooCommerce | La plus protectrice | AGPLv3 pour les plugins, l'application et la ligne de commande ; licence permissive pour les thèmes |
| Hébergeur concurrent qui modifie | Garde ses modifications | Doit les publier | Doit les publier |
| Marchand qui retouche son thème | Rien à publier | Doit publier | Rien à publier |
| Exception vendable à un hébergeur | Aucune : il n'a rien à demander | Oui | Oui |
| Complexité | Une licence | Une licence | Deux licences, une frontière à tenir |

A est la plus simple. B et C sont celles qui correspondent aux quatre protections visées. C évite d'imposer la publication à chaque marchand qui touche à son thème, au prix d'une seconde licence.

### Si le moteur n'était pas dans le téléchargement

Une application qui irait chercher le moteur sur le registre npm au premier lancement ne transmettrait pas Vendure elle-même. Nos plugins seraient alors « distribués à part », et l'exception plugin leur laisserait une licence au choix. C'est une lecture de la lettre de l'exception, à faire confirmer avant de s'y fier. Elle n'a d'intérêt que si le propriétaire veut vendre des exceptions sur les plugins à quelqu'un qui les redistribue en version fermée, et elle impose une connexion au premier lancement.

## 3. Les quatre protections

### Personne ne referme le code

**Établi par un texte**

- **[licence]** Toute copie transmise, modifiée ou non, reste sous la même licence avec son code source (GPLv3, sections 5 et 6). Chaque destinataire reçoit sa licence directement des auteurs (section 10). Les droits donnés sont irrévocables tant que les conditions sont respectées (section 2).
- **[licence]** Pour un service en ligne, seule l'AGPLv3 impose de publier une version modifiée (section 2 ci-dessus).

**Lecture raisonnable, non tranchée**

- La protection tient pour la distribution dans les deux cas, et pour l'hébergement sous AGPLv3 seulement.
- Chacun ne peut faire respecter la licence que sur ce qui lui appartient : le propriétaire sur nos parties, Vendure sur le moteur.
- Vendure garde la possibilité de vendre son moteur sous licence commerciale. Un de ses clients peut garder fermées ses modifications du moteur. Nos parties, elles, restent sous notre licence.
- Un plugin tiers qui n'utilise que Vendure peut rester fermé s'il est distribué à part (exception plugin). Un plugin qui s'appuie sur nos plugins relève de notre licence.

### Personne n'utilise le nom

**Établi par un texte**

- **[licence]** La GPLv3 ne donne aucun droit sur un nom. Elle permet d'ajouter à nos parties trois mentions utiles (section 7) : le refus d'accorder des droits de marque (e), l'obligation de signaler une version modifiée comme différente de l'originale et l'interdiction de tromper sur l'origine (c), et la conservation de mentions légales ou d'attributions d'auteur raisonnables (b). **[doc]** La FSF considère qu'on ne peut pas imposer par ce moyen de garder un logo, et que l'outil pour un logo est la marque (publications du 27 janvier et du 15 avril 2026).
- **[loi]** Dans l'Union européenne, « la marque de l'Union européenne s'acquiert par l'enregistrement » (règlement 2017/1001, article 6). Son titulaire peut interdire à un tiers d'utiliser dans la vie des affaires un signe identique ou similaire pour des produits ou services identiques ou similaires (article 9). **[doc]** En France, l'INPI écrit que le dépôt « vous confère des droits exclusifs sur votre marque ». Tarif du dépôt électronique : 190 € pour une classe de produits ou services, 40 € par classe supplémentaire.
- **[loi]** Deux limites. Un tiers peut utiliser la marque pour désigner les produits du titulaire comme étant les siens, notamment pour indiquer à quoi sert son propre produit ou service, s'il le fait honnêtement (article 14). Le titulaire ne peut pas s'opposer à l'usage de la marque pour des produits qu'il a lui-même mis sur le marché (article 15).
- **[doc]** Les politiques de marque lues appliquent ce cadre. La fondation WordPress interdit son nom dans un nom de produit ou de domaine et demande d'écrire « Hosting for WordPress » plutôt que « Managed WordPress Hosting ». Automattic écrit que ses licences open source « cover copyright only » et interdit « WooCommerce Hosting » comme nom de service.

**Lecture raisonnable, non tranchée**

- Avec une marque enregistrée, le propriétaire peut empêcher un concurrent d'appeler son produit ou son service d'hébergement du même nom. Il ne peut pas l'empêcher d'écrire honnêtement « hébergement pour [nom] » ou « compatible avec [nom] ».
- La protection suppose, dans l'ordre : un nom choisi (le ticket [#30](https://github.com/Lavic69/E-com-system-AI/issues/30) est ouvert), une recherche de disponibilité, un dépôt couvrant au moins le logiciel et le service d'hébergement, une politique de marque publiée dans le dépôt, et la mention de la section 7(e) à côté de la licence.
- Pour qu'un tiers puisse revendre le logiciel « en changeant le nom », comme le propriétaire l'accepte, le nom et le logo doivent se remplacer par un réglage, sans chasse dans tout le code.

**Avis de juriste**

- La recherche de disponibilité et le dépôt, qui sont une dépense à autoriser. Le choix entre marque française et marque européenne.
- Savoir si la marque permet d'interdire à quelqu'un de redistribuer sous son nom la copie exacte publiée par le propriétaire.
- Ce qui protège le nom avant son enregistrement.

### Le propriétaire seul peut vendre des exceptions

**Établi par un texte**

- **[doc]** La FSF décrit et admet la pratique. Elle repose sur une licence copyleft, et seul le titulaire des droits peut accorder l'exception : « Someone else, who received the code under the GNU GPL or another copyleft license, cannot grant an exception » ([« Selling Exceptions to the GNU GPL »](https://www.gnu.org/philosophy/selling-exceptions.html)). L'auteur peut publier son code sous plusieurs licences non exclusives ([`ReleaseUnderGPLAndNF`](https://www.gnu.org/licenses/gpl-faq.html#ReleaseUnderGPLAndNF)) et n'est pas lié par sa propre licence ([`DeveloperViolate`](https://www.gnu.org/licenses/gpl-faq.html#DeveloperViolate)).
- **[licence]** Sans accord particulier, ce qu'un contributeur ajoute à un dépôt GitHub est placé sous la licence du dépôt, et rien de plus (conditions de GitHub, D.6). Le propriétaire recevrait alors ces contributions sous AGPLv3 comme tout le monde et ne pourrait pas vendre d'exception dessus.
- **[licence] [amont]** Trois pratiques existent. La FSF demande une cession du copyright ([`AssignCopyright`](https://www.gnu.org/licenses/gpl-faq.html#AssignCopyright)). Vendure et Odoo demandent une licence large, perpétuelle et irrévocable, qui inclut le droit de « sublicense », et le contributeur garde ses droits. Le fichier de licence de WordPress indique « Copyright 2011-2026 by the contributors » : les droits y restent répartis entre tous les contributeurs.
- **[code]** L'historique du dépôt ne compte qu'un auteur. Aucune contribution extérieure n'a encore été reçue.
- **[loi]** Un programme n'est protégé par le droit d'auteur que s'il est original, c'est-à-dire s'il est « la création intellectuelle propre à son auteur », et l'auteur est une personne physique ou un groupe de personnes physiques (directive 2009/24/CE, articles 1 et 2). **[code]** 23 des 61 commits du dépôt, toutes branches confondues, sont cosignés par un assistant IA.

**Lecture raisonnable, non tranchée**

- L'exception ne porte que sur nos parties. Elle ne libère jamais l'acheteur de la GPLv3 de Vendure sur le moteur. Ce qu'elle permet à elle seule :
  - à un hébergeur, garder privées ses modifications de nos parties. C'est le cas le plus net, parce que la GPLv3 du moteur ne demande rien à un hébergeur. Il n'existe que si nos parties sont sous AGPLv3 ;
  - à un marchand ou à son prestataire, ne pas publier un développement sur mesure ;
  - à un redistributeur, livrer en version fermée l'application, la ligne de commande ou le site de vente, s'ils sont bien des programmes séparés.
- Pour redistribuer en version fermée nos plugins avec le moteur, l'acheteur a besoin de notre exception et, en plus, soit de livrer les plugins à part du moteur (exception plugin), soit d'une licence commerciale de Vendure.
- Un accord de contribution du type de ceux de Vendure et d'Odoo suffit : une cession complète n'est pas nécessaire. Il doit exister avant la première contribution extérieure acceptée.
- Les versions déjà publiées sous copyleft le restent pour ceux qui les ont reçues. Une exception ne retire rien au public.

**Avis de juriste**

- La rédaction de l'accord de contribution et sa validité en droit français. Les règles françaises sur la cession de droits d'auteur n'ont pas pu être lues à la source.
- La part du code écrite avec un assistant IA. Si un tribunal jugeait qu'un passage n'a pas d'auteur humain, il n'y aurait sur ce passage ni licence à faire respecter ni exception à vendre. La question n'est tranchée par aucun des textes lus.

### L'hébergement officiel est celui du propriétaire

**Établi par un texte**

- **[licence]** La GPLv3 interdit toute restriction ajoutée à l'exercice des droits qu'elle donne (section 10), et un destinataire peut retirer une telle restriction (section 7). Faire tourner le programme est permis sans condition (section 2).
- **[doc]** Une licence qui interdit un usage ou un métier n'est pas open source : « The license must not restrict anyone from making use of the program in a specific field of endeavor » ([définition de l'OSI](https://opensource.org/osd), critère 6).
- **[licence]** Pour les plugins livrés avec le moteur, une telle clause contredirait aussi la section 5(c) de la GPLv3 de Vendure.

**Lecture raisonnable, non tranchée**

- Aucune licence open source ne peut réserver l'hébergement. Le propriétaire a déjà accepté qu'un tiers revende le logiciel tel quel sous un autre nom : c'est cohérent avec ce que les textes permettent.
- « Officiel » tient à quatre choses que la licence ne touche pas : la marque, le nom de domaine, la signature des versions publiées, et le fait que la mise en ligne « en un clic » de l'application pointe par défaut vers l'hébergement du propriétaire. Un tiers peut modifier ce réglage dans sa propre version, sous un autre nom.
- Sous AGPLv3, un hébergeur concurrent doit publier ses améliorations. Il ne peut pas prendre l'avantage par des modifications gardées secrètes.

## 4. Le nom Vendure : mentions à livrer, mentions à l'écran, usage du nom

**Établi par un texte**

- **[licence]** Ce qui doit accompagner chaque copie est listé en section 1 : avis de copyright, avis de licence, absence de garantie, texte de la licence. Le texte dit « along with the Program » : un fichier livré avec l'application suffit.
- **[licence]** Le `LICENSE.md` de Vendure ne contient qu'un terme additionnel, l'exception plugin, qui est une permission. Aucune obligation d'attribution, de logo ou de mention à l'écran. Relu le 19 décembre 2026 au tag `v3.8.0`.
- **[licence]** La section 5(d) ne joue pas : les interfaces de Vendure n'affichent pas de mentions légales, et notre interface est un programme que nous écrivons.
- **[licence]** Pour un programme à interface graphique, l'annexe de la GPLv3 conseille une fenêtre « À propos » (« for a GUI interface, you would use an "about box" »). C'est un conseil donné à l'auteur pour son propre programme.
- **[registre]** Le registre américain des marques porte la marque verbale VENDURE, enregistrement n° 7064496 du 30 mai 2023, en classe 9 (logiciels téléchargeables de commerce en ligne), fondée sur l'enregistrement international n° 1663186 du 20 janvier 2022. Le titulaire inscrit est une personne physique domiciliée en Autriche, pas la société éditrice.
- **[doc]** Vendure ne publie pas de politique de marque. Sa page [Brand](https://vendure.io/brand) ne donne que des règles de présentation du logo.
- **[loi]** L'article 14 du règlement 2017/1001 permet de citer la marque d'un autre pour désigner son produit, de façon honnête.

**Lecture raisonnable, non tranchée**

- Rien n'oblige à afficher « Vendure » sur un écran de travail, ni à écrire « construit sur Vendure » où que ce soit.
- Le nom doit figurer à trois endroits, pour des raisons légales et non de marque : dans le dossier de licences livré avec l'application, dans une page « Licences open source » accessible depuis « À propos », et sur la page de téléchargement, à côté du lien vers le code source. Dans la page « Licences », il apparaît dans une liste de plusieurs centaines de composants.
- Écrire « construit sur Vendure » dans la documentation ou le README est un usage descriptif permis, s'il est exact et sans logo ni suggestion de partenariat. Mettre le nom ou le logo de Vendure dans notre nom de produit, notre nom de domaine ou notre publicité ne le serait pas.
- Dire clairement dans le README quel moteur est embarqué est aussi la manière la plus simple de ne tromper personne sur l'origine du logiciel.

**Avis de juriste**

- Présenter sous notre seul nom un logiciel dont le moteur est écrit par un autre peut relever, selon le pays, de règles sur la tromperie ou la concurrence déloyale. La recherche précédente l'avait déjà signalé. Les mentions ci-dessus réduisent ce risque sans le faire trancher.

## 5. Les canaux de distribution sur Mac

### Téléchargement direct, signé et notarisé

**Établi par un texte**

- **[doc]** La notarisation est un contrôle automatique : « Notarization of macOS software is not App Review ». Le service d'Apple cherche du contenu malveillant et vérifie la signature. Elle exige un certificat « Developer ID » ([documentation Apple](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)). Distribuer des applications demande d'adhérer au programme développeur, à 99 USD par an.
- **[licence]** Le contrat du programme développeur demande de respecter les licences des logiciels libres inclus (3.3.4 A (v)) et précise que ces licences ne doivent pas prétendre obliger Apple à révéler ses clés de signature (5.1). La section 5.3 décrit la notarisation et n'impose aucune condition à l'utilisateur final.
- **[doc]** Un utilisateur peut ouvrir une application non notarisée par le bouton « Open Anyway » des réglages de confidentialité et sécurité ([assistance Apple](https://support.apple.com/en-us/102445)).

**Lecture raisonnable, non tranchée**

- Ce canal est compatible avec la GPLv3. Signer l'application n'ajoute aucune restriction aux droits du marchand, qui peut toujours faire tourner une version modifiée. La GPLv3 n'exige pas de remettre la clé de signature (voir la section 1 de ce document). Le marchand ne reçoit aucun contrat d'Apple pour notre application.
- Apple peut retirer la notarisation d'une application qu'il juge dangereuse, et elle peut alors cesser de s'ouvrir (5.3). C'est un risque d'exploitation, sans rapport avec la licence.

### Mac App Store

**Établi par un texte**

- **[licence]** Toute application de l'App Store est fournie sous le contrat standard d'Apple ou sous un contrat du développeur. Le contrat standard accorde une licence « nontransferable » et interdit de transférer, de redistribuer ou de sous-licencier l'application. Sa réserve en faveur des licences des composants open source ne figure que dans la phrase suivante, qui porte sur la copie et la modification. Un contrat du développeur doit respecter des clauses minimales : la licence « must be limited to a non-transferable license », et il ne peut pas prévoir de règles d'usage contraires aux conditions d'Apple (contrat du programme développeur, annexe B de l'annexe 1).
- **[licence]** Les règles d'usage d'Apple s'appliquent à tout contenu de l'App Store : tout autre usage est « a material breach ».
- **[doc]** La FSF a conclu en 2010 que ces conditions ajoutent des restrictions interdites par la GPL, et que l'analyse vaut pour toutes les versions de la GPL et de l'AGPL ([billet du 26 mai 2010](https://www.fsf.org/blogs/licensing/more-about-the-app-store-gpl-enforcement)). Les conditions d'Apple ont changé depuis ; la clause de licence non transférable est toujours là.
- **[doc]** Les règles techniques du Mac App Store imposent le bac à sable, interdisent de télécharger du code supplémentaire et réservent les mises à jour à l'App Store ([règle 2.4.5](https://developer.apple.com/app-store/review/guidelines/)).

**Lecture raisonnable, non tranchée**

- Le propriétaire peut placer son propre code sur l'App Store, puisque sa licence ne le lie pas. Le moteur n'est pas à lui : le distribuer sous des conditions non transférables contredit la GPLv3 de Vendure, sauf accord écrit de Vendure.
- Les règles techniques gênent en plus une application qui démarre un serveur local et le met à jour.
- **[amont]** WordPress Studio, l'application de bureau open source d'Automattic qui sert de référence au projet, est sous GPLv2 et se télécharge directement depuis le site de l'éditeur.

**Avis de juriste**

- Le Mac App Store, si ce canal devenait nécessaire.

## 6. Le cas du service

### La boutique en ligne hébergée par le propriétaire pour un marchand

**Établi par un texte**

- **[licence]** L'usage par un réseau, sans remise de copie, n'est pas une transmission (GPLv3, section 0). Sans transmission, on fait tourner et on modifie sans condition (section 2). **[doc]** Vendure : « Running your own store on Vendure Framework is not distribution. Shoppers use your store over the network and receive no copy ».
- **[licence]** Confier une copie à un prestataire pour qu'il la fasse tourner pour notre compte, sous notre contrôle, est permis sans les conditions de la transmission (section 2). C'est le cas du prestataire d'hébergement.
- **[code]** Ce que la boutique en ligne envoie aux navigateurs vient du site de vente, qui ne contient pas de code Vendure.

**Lecture raisonnable, non tranchée**

- Héberger la boutique d'un marchand ne crée aucune obligation envers Vendure, même avec un moteur modifié.
- Si nos parties sont sous AGPLv3, le propriétaire n'est pas lié par sa propre licence. Il le deviendrait pour une contribution extérieure acceptée sans accord de contribution. Comme tout le code est public, un lien vers le dépôt depuis le service règle la question.
- Un tiers qui héberge une version modifiée sous AGPLv3 doit proposer le code aux utilisateurs à distance : les marchands qui pilotent leur boutique et les visiteurs du site de vente. Prévoir un emplacement pour ce lien, dans l'application et sur le site de vente, rend l'obligation facile à remplir.
- Remettre au marchand une copie du logiciel de sa boutique, s'il part s'héberger ailleurs, est une transmission. Tout étant public, elle ne demande rien de plus que ce qui est décrit en section 1.

### Une interface servie au navigateur, sans code Vendure

**Établi par un texte**

- **[doc]** Un programme envoyé au navigateur du visiteur, souvent en JavaScript, lui est distribué, et s'il est sous GPL son code source lui est dû ([`UnreleasedMods`](https://www.gnu.org/licenses/gpl-faq.html#UnreleasedMods)).
- **[code]** L'interface actuelle (`apps/dashboard`) dépend de `@vendure/dashboard`. La nouvelle interface n'utilisera ni ce paquet ni `@vendure-io/ui`.

**Lecture raisonnable, non tranchée**

- Une interface sans aucun code Vendure n'est plus atteinte par la licence de Vendure. La question laissée ouverte par la recherche précédente (le Dashboard envoyé au navigateur de marchands tiers) disparaît avec lui.
- Notre licence s'applique à la place. Le propriétaire, qui sert sa propre interface, n'a pas d'obligation envers lui-même. Un tiers qui sert une version de cette interface la distribue à chaque visite et doit en proposer le code source.
- Les bibliothèques tierces de l'interface gardent leurs propres avis de licence, que les outils de compilation retirent souvent. Un fichier de licences servi avec l'interface y répond.

## 7. Comment d'autres projets combinent licence, marque et revenus

| Projet | Licence du cœur | Parties fermées | Accord des contributeurs | Marque | Revenus visibles dans les textes |
|---|---|---|---|---|---|
| Odoo | LGPLv3 depuis la version 9 (la version 8 était en AGPLv3) | Odoo Enterprise et les applications d'Odoo SA, sous licences propriétaires | Licence, pas cession | Politique officielle non trouvée | Abonnement Enterprise |
| Vendure | GPLv3, ou licence commerciale ; MIT avant la version 3 | Plugins commerciaux | Licence avec droit de sous-licencier | Enregistrée aux États-Unis ; pas de politique publiée | Plans payants |
| WordPress | GPLv2 ou ultérieure | Aucune dans le cœur | Aucun trouvé ; droits répartis entre les contributeurs | Détenue par une fondation, licence commerciale exclusive à Automattic | Hébergement WordPress.com |
| WooCommerce | GPLv3 | Aucune dans le cœur | Non vérifié | Détenue par Automattic | Thèmes et extensions payants |
| PrestaShop | OSL 3.0 pour le cœur, AFL 3.0 pour les modules | Non vérifié | Pas d'accord mentionné | Détenue par PrestaShop SA | Non lus |
| Spree | BSD-3-Clause | Une « Enterprise Edition » | Non vérifié | Non vérifié | Non lus |

**Établi par un texte**

- **Odoo.** **[doc]** « Odoo 19 Community Edition is licensed under LGPL version 3 » ; Odoo 8 était en AGPLv3 ([page Licenses](https://www.odoo.com/documentation/19.0/legal/licenses.html)). **[licence]** La licence Enterprise n'autorise l'usage qu'avec un abonnement valide et interdit de publier, distribuer ou vendre des copies. **[amont]** Sur l'accord des contributeurs, Odoo écrit : « This CLA is not a copyright assignment, it is a pure license agreement. You keep the full copyright for your contributions » (`doc/cla/sign-cla.md`). L'accord inclut le droit de « sublicense ». **Ce qui avait été dit de mémoire est donc à corriger sur ce point : il n'y a pas de cession.**
- **Vendure.** **[licence]** Double licence, exception plugin, et un accord de contribution qui accorde une licence « perpetual, worldwide, non-exclusive [...] irrevocable » avec le droit de « sublicense », le contributeur gardant ses droits. **[doc]** Vendure est passé de la licence MIT à la GPLv3 avec sa version 3 ([annonce du 19 juin 2024](https://vendure.io/blog/license-change-announcement)). Ses plans payants et ses plugins commerciaux sont décrits dans la recherche précédente.
- **WordPress.** **[licence]** GPLv2 ou ultérieure, « Copyright 2011-2026 by the contributors ». **[doc]** Le projet considère que les plugins et les thèmes sont des œuvres dérivées qui héritent de la GPL ([page License](https://wordpress.org/about/license/)). La marque appartient à la fondation WordPress, et Automattic en détient la licence commerciale exclusive ([politique de marque](https://wordpressfoundation.org/trademark-policy/)).
- **WooCommerce.** **[amont]** « License: GPLv3 » (`readme.txt`). **[doc]** Automattic détient les marques Woo et écrit que le nom d'un produit tiers « must not include "Woo" or "WooCommerce" » ([règles de marque](https://woocommerce.com/trademark-guidelines/)). Ses conditions de service citent parmi les services payants les formules WordPress.com et les thèmes et extensions Woo.
- **WordPress Studio.** **[amont]** Application de bureau et ligne de commande d'Automattic, sous GPLv2, proposée en téléchargement direct pour Mac, Windows et Linux.
- **PrestaShop.** **[amont]** « PrestaShop Core is licensed under OSL-3.0 and PrestaShop Modules are licensed under AFL-3.0 ». **[licence]** L'OSL 3.0 traite la mise à disposition par un réseau comme une distribution (article 5), ce qui la rapproche de l'AGPLv3, et n'accorde aucun droit sur les marques (article 4). **[doc]** Les marques appartiennent à PrestaShop SA, qui interdit leur usage dans un nom de domaine.
- **Spree.** **[amont]** Le cœur est sous BSD-3-Clause, une licence permissive, et le README propose une « Enterprise Edition ».

**Lecture raisonnable, non tranchée**

- Aucun des projets lus ne réunit les quatre protections. WordPress en a trois : copyleft, marque, hébergement de référence. Il ne peut pas vendre d'exceptions, parce que les droits sont répartis entre tous les contributeurs. Vendure a le copyleft, l'accord de contribution et la licence commerciale, sans politique de marque publiée.
- Le modèle visé emprunte la marque et l'hébergement à WordPress, et l'accord de contribution et la vente d'exceptions à Vendure.
- Odoo et Spree reposent sur des compléments fermés, que le propriétaire a écartés.
- Vendure a déjà changé de licence une fois. Les versions déjà publiées sous GPLv3 le resteront ; une version future pourrait porter d'autres conditions.

## 8. Le dépôt public sans fichier de licence

**Établi par un texte**

- **[doc]** GitHub : « without a license, the default copyright laws apply, meaning that you retain all rights to your source code and no one may reproduce, distribute, or create derivative works from your work » ([« Licensing a repository »](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)).
- **[licence]** En rendant le dépôt public, on accorde aux autres utilisateurs de GitHub le droit de le voir et d'en faire une copie sur GitHub (« fork »), et rien d'autre (conditions de GitHub, D.5).
- **[doc]** `"private": true` dans `package.json` empêche seulement une publication accidentelle sur le registre npm ([documentation npm](https://docs.npmjs.com/cli/v11/configuring-npm/package-json)). Ce réglage ne dit rien de la licence.
- **[code]** Aucun fichier de licence, aucun champ `license` dans nos quatre `package.json`. Le README présente un « projet de plateforme e-commerce open source ».
- **[code]** Le dépôt ne contient aucun fichier de Vendure : les paquets sont seulement nommés dans `package.json` et installés à part.

**Lecture raisonnable, non tranchée**

- Aujourd'hui, personne d'autre que le propriétaire n'a le droit d'utiliser, de modifier ou de redistribuer ce code. Le mot « open source » du README n'accorde aucun droit et peut tromper un lecteur.
- Cette situation ne contrevient pas à la licence de Vendure. Nos plugins y sont publiés à part du moteur et sans son code : l'exception plugin permet alors n'importe quelles conditions, y compris aucune.
- Le propriétaire étant le seul auteur, il peut choisir la licence seul. Après la première contribution extérieure, il lui faudrait l'accord de chaque contributeur pour en changer.

**À ajouter au dépôt, une fois la licence choisie**

1. Un fichier `LICENSE` à la racine avec le texte complet de la licence, sans coupe. La FSF rappelle que le préambule en fait partie ([`GPLOmitPreamble`](https://www.gnu.org/licenses/gpl-faq.html#GPLOmitPreamble)).
2. Une ligne de copyright et un avis de licence dans le README et, de préférence, en tête de chaque fichier source ([`NoticeInSourceFile`](https://www.gnu.org/licenses/gpl-faq.html#NoticeInSourceFile)).
3. Le champ `license` de chaque `package.json`, avec l'identifiant de la licence. `"private": true` peut rester.
4. Si l'option C est retenue, un fichier de licence par dossier et une phrase du README qui dit quelle licence couvre quoi.
5. Les termes ajoutés au titre de la section 7 : refus de droits de marque, mentions légales à conserver.
6. Un fichier de mentions des composants tiers, dont les fichiers de licence de Vendure.
7. Une politique de marque, quand le nom existera.
8. Un fichier de règles de contribution et l'accord de contribution, avant d'accepter la moindre proposition extérieure.
9. Dans le README : quel moteur est embarqué, et où se trouve le code source de chaque version publiée.

Le choix de la licence est difficile à défaire. La carte prévoit de l'écrire dans `docs/adr/`.

## Ce qu'il reste à décider

Les réponses recommandées sont celles qui suivent le plus directement les textes lus. Elles restent des choix du propriétaire.

1. **Quelle licence pour nos parties ?** Recommandé : l'option C, AGPLv3 pour les plugins, l'application et la ligne de commande, et une licence permissive pour les thèmes. L'option A est plus simple et renonce à la protection face aux hébergeurs.
2. **Quel accord pour les contributeurs ?** Recommandé : une licence avec droit de sous-licencier, sur le modèle de Vendure et d'Odoo, rédigée ou relue par un juriste.
3. **Quel canal sur Mac ?** Recommandé : le téléchargement direct signé et notarisé, sans Mac App Store.
4. **Où placer les mentions de Vendure ?** Recommandé : un dossier de licences dans l'application, une page « Licences open source » depuis « À propos », et une phrase dans le README. Rien sur les écrans de travail.
5. **Faut-il déposer une marque ?** Recommandé : oui, dès que le nom est choisi, après une recherche de disponibilité. C'est une dépense à autoriser.
6. **Faut-il une consultation de juriste avant la première publication sous licence ?** Recommandé : oui, une seule, sur la liste de la section suivante.
7. **Faut-il écrire à Vendure ?** Recommandé : non pour distribuer sous GPLv3, les textes suffisent. Oui seulement si le Mac App Store ou une exception sur les plugins livrés avec le moteur devenait un besoin.

## Ce qui n'a pas été établi

- **Le droit français.** Légifrance refuse la lecture automatique. Les règles du code de la propriété intellectuelle sur la cession de droits d'auteur, sur les logiciels et sur les marques n'ont pas été lues à la source. Les textes européens cités l'ont été.
- **Le statut de la coque** qui embarque et démarre le moteur : programme séparé ou partie d'un tout. Même question pour les types générés à partir du schéma de l'API.
- **La lecture de l'exception plugin** pour une application qui téléchargerait le moteur au premier lancement.
- **La protection par le droit d'auteur du code écrit avec un assistant IA.** Les conditions d'utilisation des assistants employés n'ont pas été lues.
- **La marque Vendure en Europe.** Seul le registre américain a été consulté. Les pays couverts par l'enregistrement international n'ont pas été vérifiés, ni les registres de l'INPI et de l'office européen.
- **Notre propre nom** : il n'existe pas encore, aucune recherche de disponibilité n'a été faite. Les tarifs de l'office européen n'ont pas pu être lus.
- **Les politiques de marque complètes d'Odoo et de PrestaShop**, et les accords de contribution de WooCommerce, de PrestaShop et de Spree.
- **Les licences de ce qui sera réellement livré.** L'application n'existe pas. Le relevé porte sur le fichier de verrouillage actuel, outils de développement compris. La compatibilité de chaque licence tierce avec la GPLv3 n'a pas été vérifiée une à une. Quatre paquets tiers n'y déclarent pas de licence (`@vendure/dashboard`, `busboy`, `cli-table`, `streamsearch`). Les licences de Node.js et de la base de données qui seraient embarqués n'ont pas été lues.
- **La licence commerciale de Vendure pour un distributeur** : elle n'est pas publique.
- **Les versions de Vendure postérieures à la 3.8.0** : leurs fichiers de licence n'ont pas été relus.
- **Les autres endroits où le nom Vendure peut apparaître** : courriels, en-têtes de l'API, messages de démarrage du serveur.
- **La pratique réelle du Mac App Store** pour des applications contenant du code GPL d'un tiers, et tout autre canal (gestionnaires de paquets, autres boutiques).
- **Le droit d'autres pays que l'Union européenne**, où des marchands pourraient télécharger l'application.
- **Rien n'a été essayé.** Ni signature, ni notarisation, ni construction de l'application.

## Sources

Textes de licence

- GPLv3, copie du dépôt de Vendure : <https://github.com/vendurehq/vendure/blob/v3.8.0/license/gpl-3.0.txt> (sections 0 à 8, 10, 12, 13 et annexe)
- AGPLv3 : <https://www.gnu.org/licenses/agpl-3.0.txt> (section 13)
- `LICENSE.md` de Vendure : <https://github.com/vendurehq/vendure/blob/v3.8.0/LICENSE.md>
- Exception plugin : <https://github.com/vendurehq/vendure/blob/v3.8.0/license/plugin-exception.txt>
- FAQ de licence de Vendure : <https://github.com/vendurehq/vendure/blob/v3.8.0/license/license-faq.md>
- Accord de contribution de Vendure : <https://github.com/vendurehq/vendure/blob/v3.8.0/license/CLA.md>, et `CONTRIBUTING.md` au même tag
- Paquets installés : `package.json` de `@vendure/core`, `@vendure/common` et `@vendure/asset-server-plugin` 3.8.0

FSF

- FAQ GPL, mise à jour du 13 janvier 2026 : <https://www.gnu.org/licenses/gpl-faq.html> (entrées citées dans le texte)
- « Selling Exceptions to the GNU GPL » : <https://www.gnu.org/philosophy/selling-exceptions.html>
- « More about the App Store GPL Enforcement », 26 mai 2010 : <https://www.fsf.org/blogs/licensing/more-about-the-app-store-gpl-enforcement>
- « You cannot use the GNU (A)GPL to take software freedom away », 15 avril 2026 : <https://www.fsf.org/blogs/licensing/agpl-is-not-a-tool-for-taking-freedom-away>
- « GPL-compliant reasonable legal notices and author attributions », 27 janvier 2026, citée d'après la recherche précédente : <https://www.fsf.org/blogs/community/gpl-compliant-legal-notices-author-attributions>

Vendure, pages lues le 19 décembre 2026

- Licensing : <https://vendure.io/licensing>
- Brand : <https://vendure.io/brand>
- Mentions légales : <https://vendure.io/company/legal-notice>
- Annonce du changement de licence, 19 juin 2024 : <https://vendure.io/blog/license-change-announcement>

Apple, pages lues le 19 décembre 2026

- Contrat du programme développeur (sections 3.3.4, 5.1, 5.3 ; annexe 1 et son annexe B) : <https://developer.apple.com/support/terms/apple-developer-program-license-agreement/>
- Conditions des services multimédias, version du 14 septembre 2026 (règles d'usage, contrat de licence standard) : <https://www.apple.com/legal/internet-services/itunes/us/terms.html>
- Contrat de licence standard : <https://www.apple.com/legal/internet-services/itunes/dev/stdeula/>
- Notarisation : <https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution>
- Ouverture d'une application non notarisée : <https://support.apple.com/en-us/102445>
- Règles de l'App Store, règle 2.4.5 : <https://developer.apple.com/app-store/review/guidelines/>
- Prix du programme développeur : <https://developer.apple.com/programs/whats-included/>

Droit des marques et droit d'auteur

- Règlement (UE) 2017/1001 sur la marque de l'Union européenne, articles 6, 9, 14 et 15 : <https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32017R1001>
- Directive 2009/24/CE sur la protection des programmes d'ordinateur, articles 1 et 2 : <https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32009L0024>
- INPI, dépôt et coût d'une marque : <https://www.inpi.fr/realiser-demarches/propriete-intellectuelle/deposant-et-cout-dune-marque> et <https://www.inpi.fr/proteger-vos-creations/proteger-votre-marque/les-etapes-cles-du-depot-de-marque>
- Registre américain des marques, numéro de série 79341292 : <https://tsdr.uspto.gov/statusview/sn79341292>

GitHub, npm, définition de l'open source

- Conditions de service de GitHub, sections D.5 et D.6 : <https://docs.github.com/en/site-policy/github-terms/github-terms-of-service>
- « Licensing a repository » : <https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository>
- « No License » : <https://choosealicense.com/no-permission/>
- Champs `private` et `license` de `package.json` : <https://docs.npmjs.com/cli/v11/configuring-npm/package-json>
- Définition de l'open source par l'OSI : <https://opensource.org/osd>

Projets comparés

- Odoo, licences : <https://www.odoo.com/documentation/19.0/legal/licenses.html> ; licence Enterprise : <https://github.com/odoo/documentation/blob/19.0/content/legal/licenses/enterprise_license.txt> ; accord des contributeurs : <https://github.com/odoo/odoo/blob/19.0/doc/cla/sign-cla.md> et <https://github.com/odoo/odoo/blob/19.0/doc/cla/icla-1.0.md> ; fichiers `LICENSE` et `COPYRIGHT` du dépôt
- WordPress, licence : <https://github.com/WordPress/WordPress/blob/master/license.txt> et <https://wordpress.org/about/license/> ; politique de marque : <https://wordpressfoundation.org/trademark-policy/>
- WooCommerce : <https://github.com/woocommerce/woocommerce/blob/trunk/plugins/woocommerce/readme.txt> ; règles de marque : <https://woocommerce.com/trademark-guidelines/> ; conditions de service d'Automattic : <https://automattic.com/tos/>
- WordPress Studio : <https://github.com/Automattic/studio> (`README.md`, `LICENSE.md`)
- PrestaShop : <https://github.com/PrestaShop/PrestaShop/blob/develop/LICENSE.md>, `docs/licenses/LICENSE.txt` et `CONTRIBUTING.md` ; mentions légales : <https://prestashop-project.org/legal>
- Spree : <https://github.com/spree/spree/blob/main/README.md>

Notre dépôt

- `package.json` à la racine et dans `apps/commerce`, `apps/dashboard`, `apps/storefront`, `packages/contracts` ; `package-lock.json`
- `apps/commerce/src/server.ts`, `worker.ts`, `migrate.ts`, `vendure-config.ts` et `src/plugins/`
- `apps/storefront/src/api.ts`
- `README.md`, et l'historique Git (nombre d'auteurs et de commits cosignés)
- Recherche précédente : `docs/recherche/marque-vendure-administration.md`, branche `research/marque-vendure-administration`
