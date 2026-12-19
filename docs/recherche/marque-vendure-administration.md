# Peut-on retirer le nom et la marque Vendure de l'administration ?

Recherche du 19 décembre 2026 pour le ticket [#28](https://github.com/Lavic69/E-com-system-AI/issues/28) de la carte [#16](https://github.com/Lavic69/E-com-system-AI/issues/16). Elle complète la recherche sur la coque (`docs/recherche/coque-dashboard-vendure.md`, branche `research/coque-dashboard-vendure`) et celle sur la langue (`docs/recherche/langue-francaise-dashboard-vendure.md`, branche `research/langue-francaise-dashboard`).

**Ce document ne vaut pas conseil juridique.** Il rapporte ce que disent les textes et signale ce qu'ils ne tranchent pas.

## Réponse courte

**Tout se remplace, sauf une mention qui n'a aucun moyen prévu : « Vendure v3.8.0 », dans le menu du compte et sous les formulaires de connexion.**

1. **Aucun texte de licence publié n'impose de garder cette mention.** La GPLv3 ne protège que des mentions légales précises, que le Dashboard n'affiche pas. Les fichiers de licence de Vendure ne contiennent aucun terme additionnel sur la marque. Vendure a rédigé une telle clause le 28 avril 2026 et l'a retirée le jour même, après revue juridique interne, en écrivant qu'une obligation de conserver un logo n'est pas un terme valable et qu'un destinataire peut la retirer. La FSF, qui a écrit la GPL, dit la même chose.
2. **Le code dit pourtant l'inverse.** Le commentaire « This is a licensing requirement » est toujours là, sur la version en cours comme sur la prochaine majeure. Aucun texte ne dit de quelle licence il parle. Le droit des marques, lui, est hors de la GPL et n'a pas été examiné.
3. **La licence commerciale ne vend pas de « marque blanche ».** Ses conditions publiques ne parlent ni de marque, ni de logo, ni de mention. Prix publiés : 199, 599 ou 2 499 € par mois selon le plan, Enterprise à partir de 60 000 € par an.
4. **Le reste se remplace par des moyens prévus ou sans protection** : logo et texte de la page de connexion (extension `login`), libellé du lien commercial (fichier `fr.po`), icône de l'onglet (dossier public à nous). Le titre de l'onglet et la suppression du lien demandent un contournement léger, sans protection en face.
5. **Le choix « coque Vendure, pages à nous » tient.** Trois voies pour la mention, section 5 : la garder, la retirer par un correctif du paquet, ou demander d'abord une réponse écrite à Vendure. La troisième est gratuite et lève le doute.

Points à faire trancher par un juriste ou par Vendure : la portée du commentaire du code, le droit des marques, et le fait que le Dashboard soit du JavaScript envoyé au navigateur des marchands (section 3).

## Méthode et niveaux de preuve

- Paquets lus, en lecture seule : `@vendure/dashboard` 3.8.0, `@vendure/core` 3.8.0, `@vendure-io/ui` 2.0.1, `@vendure-io/design-tokens` 2.0.0. Sauf mention contraire, les chemins `src/…` et `dist/…` sont ceux de `@vendure/dashboard` dans `node_modules`.
- Dépôt amont `vendurehq/vendure` au tag `v3.8.0`, comparé à `master`, `v3.9.0` et `major` le 19 décembre 2026.
- Pages publiques de Vendure et de la FSF, lues le 19 décembre 2026.
- Rien n'a été lancé ni modifié. Aucun essai de masquage de la mention.

| Marque | Sens |
|---|---|
| **[licence]** | Texte de licence : GPLv3, `LICENSE.md`, exception plugin, conditions de service de Vendure |
| **[code]** | Lu dans le code du paquet installé |
| **[doc]** | Documentation ou page publique de Vendure, ou publication de la FSF |
| **[amont]** | Issue, discussion, PR ou branche du dépôt `vendurehq/vendure` |
| **[à essayer]** | Déduit de la lecture, à confirmer sur écran avant de s'y fier |

Chaque section sépare trois degrés : **établi par un texte**, **lecture raisonnable mais non tranchée**, **avis de juriste**.

## 1. Sous GPLv3, a-t-on le droit de retirer ou de remplacer la mention et la marque ?

### Quelle licence s'applique au Dashboard

- **[code]** `@vendure/dashboard` 3.8.0 ne déclare aucune licence : pas de champ `license` dans `package.json`, pas de fichier de licence dans le paquet. Le registre npm n'en affiche pas non plus, ni pour la 3.8.0 ni pour la 3.9.0.
- **[licence]** Le fichier [`LICENSE.md`](https://github.com/vendurehq/vendure/blob/v3.8.0/LICENSE.md) à la racine du dépôt amont pose une double licence, GPLv3 ou « Vendure Commercial License », et précise que sans accord commercial écrit, c'est la GPLv3 qui s'applique. La [FAQ de licence](https://github.com/vendurehq/vendure/blob/v3.8.0/license/license-faq.md) du même dépôt l'étend à « all contributed files in this Git repository ». Le Dashboard est dans ce dépôt (`packages/dashboard`).
- **[licence]** `@vendure/core` : `GPL-3.0-or-later` (`package.json`). `@vendure-io/ui` et `@vendure-io/design-tokens` : même double licence, dans leur `LICENSE.md`.

### Ce que la GPLv3 protège dans une interface

Texte lu dans la copie fournie par Vendure, [`license/gpl-3.0.txt`](https://github.com/vendurehq/vendure/blob/v3.8.0/license/gpl-3.0.txt).

- **[licence]** Section 2 : on peut modifier et faire tourner l'œuvre « without conditions » tant qu'on ne la transmet pas à un tiers. Les conditions ne commencent qu'avec la transmission (« convey »).
- **[licence]** Section 5(d) : une version modifiée qu'on transmet doit garder les « Appropriate Legal Notices » de l'interface, mais seulement si le programme d'origine en affiche. La section 0 les définit : un avis de copyright, l'absence de garantie, le droit de redistribuer sous cette licence et le moyen de la lire.
- **[code]** Le Dashboard n'affiche rien de tel. Une recherche de « copyright », « GPL », « General Public », « warranty » et « © » dans `src/` et `index.html` ne trouve aucun texte d'interface. La mention « Vendure v3.8.0 » est un nom, une icône et un numéro de version.
- **[licence]** Section 7 : l'éditeur peut ajouter six sortes de termes, dont (b) la conservation de « reasonable legal notices or author attributions » et (e) le refus d'accorder des droits de marque. Tout autre terme restrictif est une « further restriction », et le texte dit : « you may remove that term ». La même section impose de signaler les termes ajoutés dans les fichiers source concernés.
- **[licence]** Section 3 : aucune œuvre couverte ne peut être tenue pour une mesure technique de protection au sens des lois anti-contournement.

### Les termes additionnels de Vendure : il n'y en a pas sur la marque

- **[licence]** `LICENSE.md` du dépôt amont ne contient qu'un seul terme au titre de la section 7 : une permission, l'[exception plugin](https://github.com/vendurehq/vendure/blob/v3.8.0/license/plugin-exception.txt). Aucune obligation de mention, de logo ou d'attribution. Le dossier `license/` contient `CLA.md`, `gpl-3.0.txt`, `license-faq.md`, `plugin-exception.txt` et `signatures`. Contenu identique sur `master` et sur `major` le 19 décembre 2026.
- **[licence]** Les `LICENSE.md` de `@vendure-io/ui` et de `@vendure-io/design-tokens` sont identiques entre eux et ne contiennent aucun terme additionnel.

### Ce que Vendure a dit lui-même

- **[amont]** Le composant `powered-by-vendure.tsx` et son commentaire sont arrivés avec la PR [#4531](https://github.com/vendurehq/vendure/pull/4531), fusionnée le 23 mars 2026 et publiée dans la 3.6.0.
- **[amont]** Le 28 avril 2026, le dirigeant de Vendure a ouvert la PR [#4677](https://github.com/vendurehq/vendure/pull/4677), « Add GPLv3 §7(b) Admin Dashboard attribution clause ». Le projet de clause, conservé sur la branche [`license-attribution-clause`](https://github.com/vendurehq/vendure/blob/license-attribution-clause/license/attribution-clause.txt), imposait de garder le logo de la page de connexion et les deux mentions « Vendure v… », et qualifiait de violation tout masquage par style, balisage ou configuration.
- **[amont]** Il a fermé la PR le même jour, sans fusion, « following internal legal review ». Motifs donnés dans son commentaire de clôture :
  - « Logo preservation is not a valid §7(b) term » : ce serait une « further restriction » que tout destinataire « may strip » ;
  - un opérateur de service en ligne n'entre pas dans le champ de la GPL (« SaaS operators have no GPL obligations ») ;
  - le bon outil serait la section 7(e) avec une politique de marque séparée ;
  - « Branding requirements for commercial customers belong in the VCL » ;
  - le sujet est mis en attente tant qu'aucun concurrent ne redéploie le Dashboard.
- **[code] [amont]** Le commentaire « This is a licensing requirement » et les règles `!important` sont restés tels quels : dans le paquet 3.8.0, sur `master` et sur `major`.
- **[doc]** L'ancienne administration (Admin UI, Angular) avait une option officielle `hideVendureBranding` et une option `hideVersion` ([guide « Admin UI Theming & Branding »](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/extending-the-admin-ui/admin-ui-theming-branding/index.mdx)). Le Dashboard React n'a pas d'équivalent.
- **[amont]** La demande d'options de marque pour le Dashboard, issue [#4050](https://github.com/vendurehq/vendure/issues/4050), a été convertie en discussion [#4817](https://github.com/vendurehq/vendure/discussions/4817) le 8 juin 2026. Elle est sans réponse.

### Ce que dit la FSF

- **[doc]** [« GPL-compliant reasonable legal notices and author attributions »](https://www.fsf.org/blogs/community/gpl-compliant-legal-notices-author-attributions), 27 janvier 2026 : demander de garder un lien ou un logo est acceptable « as a request », pas comme exigence. Sauf cas particuliers, « logos are neither "legal notices" nor "author attributions" ». Pour protéger un logo, l'outil est la section 7(e) : le titulaire garde ses droits de marque, et l'utilisateur garde la possibilité de retirer la marque pour diffuser ses modifications.
- **[doc]** [« You cannot use the GNU (A)GPL to take software freedom away »](https://www.fsf.org/blogs/licensing/agpl-is-not-a-tool-for-taking-freedom-away), 15 avril 2026, sur un autre éditeur : une obligation de conserver le logo du produit au titre de 7(b) est une « further restriction », que tout licencié peut retirer.

### Bilan du point 1

**Établi par un texte**

- La GPLv3 donne le droit de modifier le Dashboard, y compris son interface.
- Aucun texte de licence livré avec les paquets ou publié dans le dépôt amont n'oblige à conserver la mention, le logo ou le nom.
- Vendure a envisagé cette obligation, l'a écrite, puis l'a retirée en donnant ses raisons.
- Le code continue d'affirmer que la mention est une exigence de licence, sans dire laquelle.

**Lecture raisonnable, non tranchée**

- Le commentaire du code ne crée pas à lui seul une obligation sous GPLv3 : la section 7 demande un terme identifiable, et l'éditeur a écrit qu'un tel terme ne tiendrait pas. C'est une lecture des textes, pas une décision.
- Un commentaire de PR n'engage pas Vendure comme le ferait une licence. Il montre sa position en avril 2026. Elle peut changer : une politique de marque est annoncée comme la voie à suivre.

**Avis de juriste**

- Le droit des marques, que la GPL ne règle pas. Retirer le nom d'un tiers n'est pas l'utiliser, mais présenter sous notre nom un logiciel écrit par Vendure peut relever d'autres règles (tromperie sur l'origine, concurrence déloyale) selon le pays.
- La valeur du commentaire du code et des règles `!important` si Vendure les invoquait.
- La situation sous licence commerciale (section 2).

## 2. Ce que la licence commerciale change

**Établi par un texte**

- **[licence]** `LICENSE.md` renvoie la « Vendure Commercial License » à un accord écrit séparé avec l'éditeur. Son texte n'est pas dans le dépôt.
- **[doc]** Pour les plans Starter, Growth et Scale, cet accord est aujourd'hui la section 10 des [conditions de service](https://vendure.io/company/terms-of-service) (version 2026-10-20). L'article 10.2(c) accorde une licence sur « Vendure Framework » pour le projet, en alternative à la licence libre : « the conditions of the open-source licence do not apply to your use and modification ». Elle dure autant que l'abonnement ; à sa fin, la GPLv3 reprend (10.9).
- **[doc]** Ces conditions ne contiennent aucune clause sur la marque Vendure, son logo ou une mention à afficher. Une recherche de « brand », « logo », « trademark », « attribution » et « white » n'y trouve qu'une clause : le droit pour Vendure de citer son client et de montrer le logo du client (25.1).
- **[doc]** Les pages [Pricing](https://vendure.io/pricing), [Licensing](https://vendure.io/licensing) et [Enterprise](https://vendure.io/enterprise) ne mentionnent ni marque blanche, ni retrait de la marque, ni mention obligatoire. Aucune « option marque blanche » n'est vendue ni tarifée publiquement.
- **[doc]** Prix publiés le 19 décembre 2026, hors TVA, engagement de 12 mois facturé au mois : Starter 199 € par mois, Growth 599 €, Scale 2 499 €. Enterprise : « From €60,000 » par an, par contrat négocié. Le tarif mensuel sans engagement est annoncé plus élevé ; son montant n'a pas été relevé.
- **[doc]** Un abonnement couvre un projet, soit une base de production. Un projet peut servir plusieurs entreprises, « for example through separate channels » (définition de « Project »). Les plans payants se vendent pour leurs fonctions B2B (« Commercial Plugins »), soumises à un contrôle de licence en ligne (10.7).
- **[doc]** Distribuer Vendure à des tiers sort du cadre : « If you plan to distribute Vendure Framework to others, talk to us » (page Licensing). Le contrat Enterprise n'est pas public.

**Lecture raisonnable, non tranchée**

- Sous un plan payant, modifier le Dashboard pour notre projet est couvert par 10.2(c), et rien de public n'y interdit de retirer la mention. Mais le dirigeant de Vendure a écrit en avril 2026 que les exigences de marque pour les clients commerciaux relèvent de la licence commerciale. La licence commerciale peut donc, à terme ou par contrat, imposer la mention plutôt que la lever. Les conditions en vigueur ne le font pas, et Vendure peut les modifier (article 20).
- Les conditions définissent « Vendure Framework » en une ligne, sans lister les paquets. Que `@vendure/dashboard` et `@vendure-io/ui` y soient inclus est probable, pas écrit.

**Avis de juriste, ou réponse écrite de Vendure**

- Savoir si un plan payant donne, retire ou ne change rien au droit de retirer la mention. La seule source sûre est une réponse écrite de Vendure ou une clause dans un contrat.

**En clair :** payer un plan n'achète pas, d'après ce qui est public, le droit de retirer la marque. Ce droit n'est pas à vendre dans la grille. Un plan payant ne se justifie pas par cette seule question.

## 3. Conséquences de la GPLv3 pour une plateforme distribuée ou proposée en service

### La plateforme reste chez nous et les marchands s'y connectent

**Établi par un texte**

- **[licence]** Section 0 de la GPLv3 : l'interaction à travers un réseau, sans transfert de copie, n'est pas une transmission. Section 2 : sans transmission, on fait tourner et on modifie sans condition. La GPLv3 n'est pas l'AGPL, qui vise justement l'usage en réseau.
- **[doc]** Vendure le confirme pour les boutiques : « Running your own store on Vendure Framework is not distribution » (page Licensing) ; la FAQ de licence du dépôt répond « No » à la question de devoir donner son code aux visiteurs d'un site.
- **[amont]** Le dirigeant de Vendure l'a écrit pour le cas du service en ligne : « SaaS operators have no GPL obligations » (clôture de la PR #4677).

**Lecture raisonnable, non tranchée : le Dashboard est du JavaScript envoyé au navigateur**

- **[doc]** La [FAQ GPL de la FSF](https://www.gnu.org/licenses/gpl-faq.html#UnreleasedMods) distingue le programme qui reste sur le serveur du programme « distributed to the user when they visit the web site (often written in JavaScript) ». Pour le second, le code source doit être fourni à l'utilisateur sous GPL.
- **[code]** L'administration est une application React compilée et servie au navigateur de chaque membre. Elle contient le code de `@vendure/dashboard`, celui de `@vendure-io/ui`, et nos extensions, compilées ensemble par le plugin Vite.
- Les pages de Vendure raisonnent sur les acheteurs d'une boutique, qui ne reçoivent pas de code Vendure. Elles ne traitent pas le cas de membres extérieurs à notre société qui chargent le Dashboard.
- **[doc] [licence]** Tant que les membres appartiennent à notre seule organisation, il n'y a pas de distribution (FAQ GPL, [« InternalDistribution »](https://www.gnu.org/licenses/gpl-faq.html#InternalDistribution)). La même entrée range déjà parmi les distributions la remise de copies à des prestataires hors site ; la section 2 de la GPLv3 prévoit le cas de ceux qui travaillent exclusivement pour nous. La question se pose pleinement le jour où des marchands tiers ouvrent l'administration.
- Si cet envoi compte comme une transmission, trois effets : fournir aux marchands le code source du Dashboard tel que nous le servons, modifications comprises (sections 5 et 6) ; signaler que nous l'avons modifié (5(a)) ; et vérifier le statut de nos extensions. L'exception plugin vise les plugins « distributed separately » de Vendure et sans code de Vendure. Nos extensions sont compilées dans le même ensemble que le Dashboard.
- **[licence]** `@vendure-io/ui` vient d'un autre dépôt (`vendurehq/design`), dont la licence ne contient pas l'exception plugin.

**Avis de juriste**

- Servir le Dashboard à des marchands tiers est-il une transmission au sens de la GPLv3 ? Si oui, nos extensions d'administration doivent-elles suivre la GPLv3 ? La réponse pèse sur le modèle de la plateforme bien au-delà de la mention.

### La plateforme est remise à un marchand, qui l'héberge

- **[licence] [doc]** C'est une transmission. Le destinataire a droit au code source des paquets Vendure, modifiés ou non, sous GPLv3 (« Handing a build to someone else is distribution », page Licensing). Nos plugins gardent leur licence s'ils sont distribués à part et sans code de Vendure.
- **[doc]** La licence commerciale des plans ne couvre pas ce cas : il faut un accord avec Vendure.

### Effet sur la mention

- Retirer la mention est une modification. En service en ligne, d'après les textes cités, elle n'entraîne aucune obligation. Si le Dashboard est transmis, elle fait partie des modifications dont le code source est dû au destinataire.

## 4. Mention par mention : le moyen de la remplacer

| Mention | Où | Moyen | Prévu par Vendure ? |
|---|---|---|---|
| Logo de la page de connexion | Connexion, mot de passe oublié, réinitialisation | Extension `login.logo` | **Oui** |
| « Welcome to Vendure » et son sous-titre | Connexion | Extension `login.beforeForm`, ou `fr.po` d'extension | **Oui** |
| Mention « Vendure v3.8.0 » et son icône | Menu du compte ; sous les trois formulaires ci-dessus | Aucun réglage, aucune extension | **Non : protégée** |
| Lien « Explore Platform & Cloud » | Menu du compte | Libellé : `fr.po`. Retrait : aucun moyen prévu | Libellé oui, retrait non |
| Titre de l'onglet, suffixe « • Vendure » | Toutes les pages | Aucun réglage | Non, sans protection |
| Icône de l'onglet | Toutes les pages | Option `publicDir` de Vite | Possible, non documenté |
| Balises `description` et `author` | `index.html`, invisibles à l'écran | Transformation de `index.html` par un plugin Vite à nous | Non, sans protection |

### Page de connexion : logo et texte

- **[code] [doc]** `login.logo` remplace le logo Vendure sur les trois formulaires (`src/lib/components/login/login-form.tsx`, `forgot-password-form.tsx`, `reset-password-form.tsx`). `login.beforeForm` remplace le bloc qui contient « Welcome to Vendure » et « Sign in to access the admin dashboard ». Le [guide officiel](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/extending-the-dashboard/customizing-pages/customizing-login-page.mdx) donne l'exemple d'un « Welcome to My Brand ».
- **[code]** « Welcome to Vendure » est le seul texte du catalogue de traduction qui contient le nom (`src/i18n/locales/en.po`). Un `fr.po` d'extension peut aussi le remplacer : la surcharge d'un texte natif est déjà essayée dans le projet.
- **[amont]** En 3.9.0, `beforeForm` devient une liste. À revoir à la montée de version.
- Le projet de clause d'avril 2026 visait aussi ce logo. Il n'a pas été adopté, et l'API pour le remplacer est restée documentée.

### Mention « Vendure v… »

- **[code]** Quatre emplacements : le menu du compte (`src/lib/components/layout/nav-user.tsx`, `MenuBranding`), visible après un clic sur le nom du membre, et sous les formulaires des routes `login.tsx`, `forgot-password.tsx` et `reset-password.tsx` (`LoginBranding`), visibles en permanence sur ces pages.
- **[code]** Aucune option du plugin Vite, aucune clé de `defineDashboardExtension` et aucun réglage du serveur ne la retire. Le composant injecte une feuille de style qui force l'affichage de `[data-vendure-branding]` (`display`, `visibility`, `opacity`, `height`, `overflow`, `max-height`, `position`, tous en `!important`).
- Moyens de la retirer, aucun n'étant prévu :
  1. **Une règle CSS plus forte dans une feuille d'extension.** C'est exactement ce que la protection déclare vouloir empêcher. À écarter : on contournerait un dispositif en restant dans le rôle d'extension.
  2. **Un correctif du paquet** qui retire le composant de `nav-user.tsx` et des trois routes. C'est une modification du code source, le droit que la GPLv3 donne (voir le point 1). Le Dashboard est compilé depuis `src/` dans notre build (`index.html` charge `/src/app/main.jsx`), donc le correctif s'applique à la compilation. Le projet n'a aucun outil de correctif aujourd'hui (npm, pas de `patch-package`). **[à essayer]**
  3. **Une page de connexion à nous** sur une route non authentifiée, voie documentée (même guide, « Fully custom login pages »). Elle ne porte pas la mention. Limite : les redirections vers `/login` sont écrites en dur (`src/app/routes/_authenticated.tsx`, déconnexion dans `nav-user.tsx`). Le membre retombe donc sur la page native à l'expiration de sa session. **[code]**
  4. **Un fork du Dashboard**, même effet que le correctif, coût plus élevé.

### Lien « Explore Platform & Cloud »

- **[code]** Lien fixe vers `https://vendure.io/pricing`, écrit dans `nav-user.tsx`. Pas de point d'extension pour le menu du compte. Il ne porte pas l'attribut `data-vendure-branding` et n'était pas dans le projet de clause : rien ne le protège.
- **[code]** Son libellé passe par le catalogue (`fr.po` : « Découvrir Platform & Cloud »), donc un `fr.po` d'extension le renomme. Le lien et sa destination restent.
- **[à essayer]** Le masquer demande une règle CSS sur la structure interne du menu, ou le même correctif que pour la mention.
- **[amont]** Le lien change en amont : libellé « Plans » et paramètre de suivi en 3.9.0 (PR [#5582](https://github.com/vendurehq/vendure/pull/5582)). Sur la branche `major`, `nav-user.tsx` ne contient plus de lien vers `vendure.io`.

### Titre et icône de l'onglet

- **[code]** Le titre est calculé à chaque page : fil d'Ariane, puis « • Vendure » (`src/app/common/use-page-title.ts`, `DEFAULT_TITLE`, appliqué dans `src/app/routes/__root.tsx`). Aucune option. Même code en 3.9.0 et sur `major`.
- **[à essayer]** Sans correctif : un fournisseur `customProviders` de portée `'app'` qui réécrit `document.title` après chaque changement. C'est une course avec le code natif, donc fragile. Avec le correctif : une ligne.
- **[code]** L'icône est `public/favicon.png` du paquet. Le plugin ne fixe le dossier public que si nous ne l'avons pas fait : `config.publicDir = config.publicDir ?? path.join(packageRoot, 'public')` (`dist/vite/vite-plugin-config.js`). **[à essayer]** Déclarer `publicDir` dans `apps/dashboard/vite.config.mts`, avec notre `favicon.png` dedans, devrait suffire.
- **[code]** `index.html` du paquet déclare `description` « Vendure Admin Dashboard » et `author` « Vendure ». Rien à l'écran. **[à essayer]** Un plugin Vite à nous peut les réécrire (`transformIndexHtml`).
- **[code]** Hors parcours normal : la page de repli du plugin serveur (`dist/plugin/default-page.html`, titre « Vendure Dashboard ») s'affiche quand aucun build du Dashboard n'est trouvé.

## 5. Si la mention reste : ce que cela change pour « coque Vendure, pages à nous »

Le choix de la carte n'est pas remis en cause. Une seule mention résiste, et elle est discrète : une ligne grise de 12 px, dans un menu fermé par défaut et sous les formulaires de connexion. Elle n'apparaît sur aucune page de travail.

Trois voies, du moins coûteux au plus coûteux.

| | A. Garder la mention | B. La retirer par un correctif du paquet | C. Sortir de la coque |
|---|---|---|---|
| Ce qu'on voit | « Vendure v… » à quatre endroits ; tout le reste à notre nom | Plus aucun nom Vendure à l'écran | Plus aucun code du Dashboard |
| Coût | Nul | Un outil de correctif, quatre fichiers à reprendre à chaque montée de version (cinq avec le titre de l'onglet), et à refaire à la prochaine majeure qui reconstruit la coque | Réécrire toutes les pages natives sur l'API d'administration |
| Risque | Aucun | Contredit ce que le code annonce ; aucun texte de licence publié ne l'interdit ; droit des marques non examiné | Aucun sur la marque |
| Dépend de | Rien | De préférence une réponse écrite de Vendure ou l'avis d'un juriste | Une autre décision de la carte |

- **A est la plus simple.** Elle ne coûte rien et ne ferme rien : B reste possible plus tard.
- **Avant B, poser la question à Vendure par écrit** est gratuit et transforme une lecture en réponse. La page Licensing invite à envoyer les questions de revue juridique. Question utile : « Sous GPLv3, puis sous un plan payant, acceptez-vous qu'on retire la mention "Vendure v…" du Dashboard d'une plateforme à notre marque ? » Ce message n'a pas été envoyé : il demande l'accord du propriétaire.
- **Le correctif plutôt que le CSS.** Si la mention est retirée, la modification du code source est le droit que donne la licence. La règle CSS plus forte obtient le même écran en défaisant une protection, sans rien modifier d'assumé.
- **C ne se justifie pas par la mention seule.** La recherche sur la coque liste d'autres raisons de sortir de la coque ; celle-ci n'en ajoute pas de décisive.
- **Dans tous les cas, sans attendre** : logo et texte de connexion par l'extension `login`, libellé du lien par `fr.po`, icône par `publicDir`. Ces trois changements sont prévus ou neutres.

## Ce qui n'a pas été établi

- **Le droit des marques.** Aucune recherche de dépôt de la marque « Vendure », aucune politique de marque publiée trouvée. La page [Brand](https://vendure.io/brand) ne donne que des règles d'usage du logo. Vendure a annoncé vouloir passer par une politique de marque ; elle n'existe pas à ce jour dans le dépôt.
- **De quelle licence parle le commentaire « licensing requirement ».** Aucun texte ne le dit.
- **Le contenu du contrat Enterprise** et de tout accord commercial hors conditions de service : non publics.
- **Si la licence des plans payants couvre `@vendure/dashboard` et `@vendure-io/ui`** : « Vendure Framework » n'est pas détaillé.
- **Si servir le Dashboard à des marchands tiers est une transmission** au sens de la GPLv3, et ce que cela entraîne pour nos extensions.
- **Le tarif mensuel sans engagement** des plans : non relevé.
- **Rien n'a été essayé à l'écran.** Le correctif du paquet, `publicDir`, la réécriture du titre et le masquage du lien sont déduits du code.
- **Les versions 3.8.1 à 3.8.3** n'ont pas été lues ; la 3.9.0 et `major` l'ont été pour les seuls fichiers cités.
- **Les autres endroits où le nom peut sortir de l'administration** (courriels, en-têtes de l'API, documentation de l'API) sont hors du ticket.

## Sources

Textes de licence

- GPLv3, copie du dépôt amont : <https://github.com/vendurehq/vendure/blob/v3.8.0/license/gpl-3.0.txt> (sections 0, 2, 3, 4, 5, 6, 7)
- `LICENSE.md` du dépôt amont : <https://github.com/vendurehq/vendure/blob/v3.8.0/LICENSE.md>
- Exception plugin : <https://github.com/vendurehq/vendure/blob/v3.8.0/license/plugin-exception.txt>
- FAQ de licence du dépôt : <https://github.com/vendurehq/vendure/blob/v3.8.0/license/license-faq.md>
- `LICENSE.md` du dépôt du design system : <https://github.com/vendurehq/design/blob/main/LICENSE.md>
- Paquets installés : `node_modules/@vendure-io/ui/LICENSE.md`, `node_modules/@vendure-io/design-tokens/LICENSE.md`, `package.json` de `@vendure/core` et de `@vendure/dashboard`

Dépôt amont

- PR #4677, clause d'attribution proposée puis retirée : <https://github.com/vendurehq/vendure/pull/4677>
- Projet de clause : <https://github.com/vendurehq/vendure/blob/license-attribution-clause/license/attribution-clause.txt>
- PR #4531, origine du composant de mention : <https://github.com/vendurehq/vendure/pull/4531>
- Issue #4050 et discussion #4817, options de marque : <https://github.com/vendurehq/vendure/issues/4050>, <https://github.com/vendurehq/vendure/discussions/4817>
- PR #5582, lien commercial renommé : <https://github.com/vendurehq/vendure/pull/5582>
- Guide de la page de connexion : <https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/extending-the-dashboard/customizing-pages/customizing-login-page.mdx>
- Guide de marque de l'ancienne Admin UI : <https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/extending-the-admin-ui/admin-ui-theming-branding/index.mdx>

Pages publiques de Vendure, lues le 19 décembre 2026

- Licensing : <https://vendure.io/licensing>
- Conditions de service, version 2026-10-20 : <https://vendure.io/company/terms-of-service>
- Pricing : <https://vendure.io/pricing>
- Enterprise : <https://vendure.io/enterprise>
- Brand : <https://vendure.io/brand>
- Annonce du changement de licence, 19 juin 2024 : <https://vendure.io/blog/license-change-announcement>
- « Busting the myth of GPL », 31 juillet 2025 : <https://vendure.io/blog/busting-the-myth-of-gpl>

FSF

- « GPL-compliant reasonable legal notices and author attributions », 27 janvier 2026 : <https://www.fsf.org/blogs/community/gpl-compliant-legal-notices-author-attributions>
- « You cannot use the GNU (A)GPL to take software freedom away », 15 avril 2026 : <https://www.fsf.org/blogs/licensing/agpl-is-not-a-tool-for-taking-freedom-away>
- FAQ GPL : <https://www.gnu.org/licenses/gpl-faq.html> (entrées `UnreleasedMods`, `InternalDistribution`)

Code du paquet `@vendure/dashboard` 3.8.0

- `src/lib/components/shared/powered-by-vendure.tsx`, `src/lib/components/layout/nav-user.tsx`
- `src/lib/components/login/login-form.tsx`, `forgot-password-form.tsx`, `reset-password-form.tsx`
- `src/app/routes/login.tsx`, `forgot-password.tsx`, `reset-password.tsx`, `_authenticated.tsx`, `__root.tsx`
- `src/app/common/use-page-title.ts`, `index.html`, `public/favicon.png`
- `src/lib/framework/extension-api/types/login.ts`, `extension-api-types.ts`
- `dist/vite/vite-plugin-config.js`, `dist/plugin/dashboard.plugin.js`
