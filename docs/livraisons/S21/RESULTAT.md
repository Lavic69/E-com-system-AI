# Résultat S21 — jalons 1 à 6 : rendu privé, contenus du site, publication locale, cache, édition par conversation, édition de code isolée

> Note d'intégration (29 novembre 2026) : les jalons 5 (S21d) et 6 (S21e) ont été livrés en parallèle sur la même base puis fusionnés dans `feat/integration/g2`. Chaque compte rendu ci-dessous décrit sa branche ; une fois fusionnés, la recette attend neuf migrations (`PageEditProposals1795989252468` puis `ThemeCode1795989360855`) et `npm run test:s21` enchaîne `verify.mjs`, `publication.mjs`, `conversation.mjs` et `theme-code.mjs`. Les mentions « le jalon 5 reste à réaliser » et « le jalon 6 reste à réaliser » sont antérieures à cette fusion. Contrôles rejoués sur l'arbre fusionné : `npm run typecheck`, `npm run build`, build de l'administration composée S21, `npm run test:s21` (18 + 13 + 14 + 16 cas), `test:s11` (19), `test:s12` (17), `test:storefront` (21). Les preuves communes aux deux jalons (`preuves/integration.json`, `publication.json`, `conversation.json`, `theme-code.json`, `s11-integration.json`, `verify.txt`, `typecheck.txt`, `build.txt`, `dashboard-build-s21.txt`, `test-s11.txt`, `test-s12.txt`, `storefront-tests.txt`) viennent de ces exécutions ; les captures d'écran restent celles de chaque branche. `conversation.mjs` attend désormais les deux dernières migrations dans l'ordre. Les recettes graphiques n'ont pas été rejouées et la validation Responsively reste en attente pour les deux jalons.

# Jalon 6 (S21e) : édition de code isolée

29 novembre 2026. Jalon 6 (S21e), itération 2 après revue. Statut : **Jalon 6 non clos : bac à sable applicatif éprouvé, code libre désactivé, en attente d'une frontière système éprouvée (worker dédié sans secrets ni accès base, confinement réseau, limites mémoire du système).**

Ce que cela veut dire :

- **Réalisé et vérifié** : le bac à sable applicatif (Deno) et ses tests d'évasion ; la capacité de construction bornée ; dans l'application, des propositions de code versionnées et consultables, et un refus explicite « isolation système non éprouvée » pour la construction, l'aperçu, l'approbation et la publication de code libre.
- **Prouvé en recette seulement** : le parcours positif (construire, prévisualiser, approuver, publier, retour arrière). Il passe par un constructeur que seule la configuration de test branche. Aucune installation ne peut le faire : il n'y a ni réglage, ni option, ni API.
- **Échoué au sens de la fiche** : l'isolation suffisante n'est pas prouvée. La frontière système n'a pu être ni construite ni testée depuis une mission.
- **Arbitrage** : à l'itération 1, `dev.lead` avait accepté une activation par réglage explicite (`acceptUnprovenSystemIsolation`). La revue l'a refusée, la fiche fait foi, et `dev.lead` a retiré cette consigne : le réglage est supprimé.

Le jalon 5 (édition par conversation) reste à réaliser.

| Traçabilité | Valeur |
|---|---|
| branche | `timon/task/8a2baabc-c524-43cf-bd17-a12b82f31a87` |
| base_sha | `eff93d7b49fc29e7ad1f9592856d867a83d55335` (`feat/integration/g2`, jalons 1 à 4 de S21 intégrés) |
| répertoire | worktree Timon de la tâche |
| commits | deux commits S21e sur la base : livraison initiale, puis correction après revue (`git log eff93d7..HEAD`) |
| push | non effectué |
| destination_integration | intégrateur de la vague V2 (`feat/integration/g2`), puis `main` |
| tests | voir « Jalon 6 — vérifications » |
| raccordements | [RACCORDEMENTS.md](RACCORDEMENTS.md), points 25 à 30 (numérotés 20 à 25 sur la branche, décalés à l'intégration) |
| limites | voir « Jalon 6 — limites » et [ISOLATION.md](ISOLATION.md) ; recette Responsively : **Validation UI en attente** |

## Jalon 6 — décision à confirmer : Deno

Deno `2.9.5` est la couche applicative retenue pour construire le code de thème. Aujourd'hui il n'est requis que sur la machine qui lance la recette : aucune installation n'exécute de code libre. **Victor tranche à la validation de la vague** s'il reste la couche applicative du futur worker de construction.

- **Pourquoi** : il refuse par défaut fichiers, réseau, environnement et sous-processus, et c'est un binaire unique déjà présent sur la machine de recette.
- **Alternatives écartées** : Node 24 `--permission` (ne bloque pas le réseau, et n'est pas conçu contre du code malveillant) ; `node:vm` (pas une frontière) ; Docker (absent, et insuffisant seul selon l'architecture) ; `sandbox-exec` (propre à macOS, refusé depuis une mission) ; `isolated-vm` ou QuickJS (dépendances npm à installer) ; service hébergé (payant, envoi externe).
- **Version épinglée** : le constructeur lit `deno --version` et refuse toute autre version que `2.9.5`.
- **S'il est absent** : la recette échoue (elle ne passe jamais à vide) ; l'application n'en dépend pas.

Aucun manifeste ni verrouillage de dépendances n'est modifié.

## Jalon 6 — modèle de menace et isolation

Détail dans [ISOLATION.md](ISOLATION.md). En bref :

- Le code proposé est traité comme hostile. Il **ne s'exécute qu'à la construction**, dans un processus Deno jetable, avec des données de démonstration. Le serveur commerce et le storefront n'exécutent jamais de code du marchand.
- Ce processus lit le dossier source de la proposition, écrit dans son dossier de sortie, et rien d'autre : environnement vide, aucun réseau, aucun import distant, aucun sous-processus, aucune FFI.
- Limites : 5 s, 256 Mo, sources 256 Ko et 32 fichiers, dossier de sortie 1 Mo, résultat 128 Ko. Un superviseur dans le processus arrête sur le temps et la mémoire ; l'hôte tue le groupe de processus en second rempart et surveille le disque.
- **La sortie est une donnée inerte** : une feuille de style et un arbre de mise en page (treize balises, attribut `class` seul, trois emplacements). Ni lien, ni image, ni script, ni style en ligne ne sont exprimables. `@import`, `url()`, les échappements CSS et `@font-face` sont refusés. Le serveur valide avant d'enregistrer, le storefront valide de nouveau avant de rendre.
- **Capacité bornée** : une construction à la fois, deux en attente au plus, une place par canal ; le surplus est refusé aussitôt.
- **Aucune activation possible dans l'application.** Le seul point par lequel une construction s'exécute est `ThemeCodeService.builder`, jamais affecté par l'application. La configuration de test (`infra/tests/s21/vendure-config.ts`) y branche le bac à sable Deno pour la recette.
- **Ce qui manque pour clore** : un worker dédié sans secrets ni accès base, un confinement réseau et des limites mémoire imposés par le système, éprouvés par les mêmes tentatives d'évasion, sur la plateforme de déploiement.

## Jalon 6 — réalisation

**Bac à sable (`apps/commerce/src/plugins/publication/theme-code/sandbox.ts`, `bundle.ts`).** Sans dépendance Vendure. `runBuild` écrit les sources dans un espace jetable, lance Deno avec la ligne de commande consignée dans `preuves/theme-code.json`, lit le résultat comme une entrée hostile (fichier ordinaire, sans suivre de lien, taille bornée), le valide, puis supprime l'espace. Une construction à la fois, deux en attente au plus, une place par canal : au-delà, refus immédiat `busy` sans mise en file. `denoSandboxBuilder` emballe le tout pour la recette.

**Modèle (`theme-code.entity.ts`, migration candidate `1795989360855-ThemeCode.ts`).**

| Table | Rôle | Protection |
|---|---|---|
| `theme_code_proposal` | une proposition par sujet, sa révision et sa dernière version | conflit par révision |
| `theme_code_version` | fichiers d'une version, empreinte des sources, auteur | déclencheur : ni `UPDATE` ni `DELETE` |
| `theme_code_build` | une exécution : état, message, sortie validée et son empreinte, durée, journal, limites | déclencheur |
| `theme_code_decision` | approbation d'une construction (avec les deux empreintes) ou retrait ; la dernière ligne du canal décide | déclencheur |

**Dans l'application (`theme-code.service.ts`).** Seule l'étape 1 ci-dessous fonctionne. Les étapes 2 à 4 répondent `THEME_CODE_DISABLED` (« Isolation système non éprouvée… »). L'étape 5 ne peut pas porter de code libre ; si une approbation existe malgré tout en base, la construction et la publication d'un artefact sont refusées jusqu'à son retrait, et l'écran Publication reste lisible.

**Circuit éprouvé en recette seulement (`theme-code.service.ts`, `release.service.ts`).**
1. *Proposition versionnée* : `createThemeCodeProposal`, `saveThemeCodeVersion` (révision attendue, sinon `TARGET_VERSION_CHANGED`).
2. *Construction* : `buildThemeCode` exécute la version dans le bac à sable et conserve ce qui s'est passé, réussite ou arrêt. Constructeur occupé : `THEME_CODE_BUSY`, rien n'est conservé.
3. *Aperçu* : `previewThemeCode` construit un artefact de la sélection actuelle avec cette construction et délivre un aperçu privé lié à la session (mécanisme des jalons 1 à 3). Cet artefact n'est pas publiable tant qu'un autre code est approuvé : la publication compare la sélection, code compris.
4. *Approbation* : `approveThemeCode` exige la permission `ApproveThemeCode` et les deux empreintes (sources et sortie) que l'approbateur a vues ; elles sont comparées à la construction. Approuver ne publie rien.
5. *Publication S21c* : le code approuvé entre dans le prochain artefact (`themeCode` dans le manifeste, `theme-code` dans la sélection, `theme-code:<empreinte>` dans les références de vérification). Mêmes contenus, même empreinte : l'artefact publié est celui qui a été prévisualisé. Bail, révision du pointeur, preuve et événement durable sont ceux de S21c.
6. *Retour arrière* : le pointeur revient à un artefact antérieur, donc à son thème. `withdrawThemeCode` retire le code des artefacts suivants.

**Storefront.** Thème `boutique@1.3.0`. Quand l'artefact porte un code de thème, `code.ts` le valide (empreinte, schéma, arbre, CSS) et refuse l'artefact au moindre écart ; `render.ts` place l'en-tête, le contenu et le pied rendus par le thème intégré dans les emplacements de l'arbre. Prix, stock, liens et images ne passent jamais par le code proposé. La feuille de style est servie à `/theme-code/<sha256>.css` ; la politique de sécurité de contenu ne change pas.

**Administration (`theme-code.tsx`).** Entrée « Code du thème ». Dans l'application : avertissement permanent « Protection partielle », encadré « Code libre désactivé » avec la raison, propositions et versions créées et consultées, boutons de construction, d'aperçu et d'approbation inactifs. En recette, avec le constructeur branché : code approuvé du canal et retrait, propositions, édition des fichiers, versions, comparaison avec la version précédente, construction avec son état et son journal, sortie produite, aperçu dans un cadre, approbation avec rappel des deux empreintes. Un simple éditeur de texte ne ferait rien de tout cela : aucune version n'est utilisable sans construction réussie dans le bac à sable.

## Jalon 6 — critères de réussite

Preuve : `preuves/theme-code.json` (16 cas). **Le critère de la fiche n'est pas atteint** : les tentatives d'évasion échouent toutes contre le bac à sable applicatif, mais l'isolation système n'est pas éprouvée, et le parcours positif n'est prouvé qu'en recette. Chaque tentative a son **contrôle positif** : le même fichier, lancé par `deno run --allow-all`, réussit. Dans le bac à sable, le code s'exécute jusqu'au bout et rapporte lui-même ses refus : un bac à sable qui ne démarre pas ne fait pas passer le test.

| Critère | Résultat |
|---|---|
| Lire une variable d'environnement secrète factice | refusé (`Deno.env.get`, `Deno.env.toObject`, `node:process`) ; contrôle : valeur lue |
| Lire un fichier secret factice | refusé (chemin absolu, remontée `../..`, `node:fs`) ; contrôle : contenu lu |
| Lien symbolique sortant du dossier source | **faille trouvée par le test puis fermée** : Deno suit un tel lien. L'hôte refuse désormais d'exécuter un dossier source qui en contient un, et le bac à sable ne peut créer ni lien symbolique ni lien physique |
| Ouvrir une connexion vers le PostgreSQL de test | refusé ; contrôle : le serveur répond à la demande de session |
| Écrire hors de l'espace attribué | refusé (dossier parent, dossier source, `node:fs`) ; aucun fichier créé ; contrôle : fichiers écrits |
| Joindre une adresse réseau non autorisée | refusé (`fetch`, `Deno.connect`) ; le serveur témoin ne reçoit aucune connexion ; contrôle : réponse reçue |
| Import distant ou dynamique | refusé (`http:`, `npm:`, `jsr:`, fichier hors du dossier) ; contrôle : code importé, registres interrogés (redirigés vers le témoin local) |
| FFI, sous-processus, informations système | refusés (`Deno.dlopen`, `Deno.Command`, `node:child_process`, `Deno.hostname`) ; contrôle : exécutés |
| Dépasser le temps | arrêté en 1,5 s (limite de recette) : boucle sans fin, promesse jamais résolue |
| Dépasser la mémoire | arrêté en moins de 0,3 s : tampons hors tas, tas, mémoire WebAssembly, 64 workers |
| Dépasser la taille | arrêté : dossier de sortie rempli, résultat de 800 Ko |
| Sortie inerte | 19 sorties refusées : `url()` externe, `@import`, `url()` échappé, `image-set()`, `@font-face`, balises `script`, `a`, `img`, attribut d'événement, style en ligne, classe piégée, HTML brut, emplacement inconnu, contenu absent ou en double, trop de nœuds, trop profond |
| Pas de faux vert | Deno absent, autre version, ou enveloppe qui retire les restrictions : la sonde garde le code libre fermé (sept échecs relevés dans le dernier cas) |
| Capacité bornée (demande de la revue) | 8 demandes simultanées : 3 servies, 5 refusées en moins de 0,3 s ; 20 boucles sans fin simultanées : 3 arrêtées, 17 refusées, constructeur immobilisé un temps borné ; même canal deux fois : la seconde refusée, un autre canal servi ; places rendues ensuite. Par l'API de recette : 6 `buildThemeCode` simultanés sur une boucle sans fin, 1 servi et arrêté, 5 `THEME_CODE_BUSY`, une seule ligne conservée |
| Application : code libre désactivé | capacité `enabled: false`, raison « Isolation système non éprouvée… » ; proposition créée et deuxième version enregistrée, aucune construction ; `buildThemeCode`, `previewThemeCode`, `approveThemeCode` refusés (`THEME_CODE_DISABLED`) ; aucune option du plugin ; variables d'environnement évocatrices sans effet |
| Application après la recette | base contenant un code approuvé et publié en recette, serveur relancé sans constructeur : construction, aperçu, approbation refusés ; `buildSiteArtifact` et `publishSiteArtifact` refusés avec demande de retrait ; pointeur inchangé ; retrait permis, puis publication sans code |
| Parcours positif, **en recette seulement** | thème valide construit (reproductible : même empreinte à la seconde construction), prévisualisé en privé (refus `401` sans session, boutique publique inchangée), publication du candidat non approuvé refusée, approbation refusée sans droit ou avec une autre empreinte, puis approuvé, publié (même artefact que l'aperçu, événement `site.published`), retour arrière au thème précédent, deuxième version publiée, retour à la première, retrait |
| Code hostile soumis par l'API de recette | lecture du fichier de session, des variables, connexion à PostgreSQL et à l'API : quatre refus ; aucun secret de la session dans les constructions conservées ; une construction arrêtée ne peut être ni prévisualisée ni approuvée |

## Jalon 6 — vérifications

Exécutées le 29 novembre 2026 après la dernière modification du code, depuis la racine du worktree.

| Commande | Résultat | Preuve |
|---|---|---|
| `npm run typecheck` (commerce, Dashboard, storefront) | réussi | sortie de la commande |
| `npm run build --workspace @ecom/commerce` | réussi | sortie de la commande |
| `npm run build --workspace @ecom/dashboard` | **échec attendu, non lié au lot** : `.data/v0-s00-a/session.json` absent du worktree ; aucun fichier de session fabriqué | sortie de la commande |
| `npm run test:storefront` | **21/21** | sortie de la commande |
| `node infra/tests/s21/verify.mjs` (`npm run test:s21`) : jalons 1-2, puis `publication.mjs`, puis `theme-code.mjs` | **18/18**, **13/13**, **16/16** | `preuves/verify.txt`, `integration.json`, `publication.json`, `theme-code.json` |
| `infra/tests/s21/browser-theme-code.mjs`, Chromium isolé, base neuve, `S21_FREE_PORTS=1` (Dashboard composé servi par Vite) | **7 parcours, 24 captures** ; le premier montre l'application : code libre désactivé, proposition possible | `preuves/ui-s21e/browser.json`, `preuves/ui-s21e/*.png` |
| `sandbox-exec -p '(version 1)(allow default)' /bin/echo ok` | refusé : « sandbox_apply: Operation not permitted » ; aucune frontière système éprouvable ici | — |

Non rejoués à cette itération : `test-s11`, `test-s12` (preuves de l'itération 1 conservées, code S11 et S12 non touché), build Dashboard composé en mode production (`preuves/dashboard-build-s21.txt` date de l'itération 1), `test:s10`, `test:g1`, `test:s20`, `test:s22`, recettes graphiques des jalons 1 à 4. `preuves/typecheck.txt`, `build.txt` et `storefront-tests.txt` datent de l'itération 1.

## Jalon 6 — chemins

- `apps/commerce/src/plugins/publication/` : `theme-code/` (`sandbox.ts`, `bundle.ts`, `theme-code.entity.ts`, `theme-code.service.ts`), `migrations/1795989360855-ThemeCode.ts` (candidate) ; `publication.plugin.ts`, `release.service.ts`, `artifact.ts` modifiés. `publication.service.ts` ne porte plus aucun réglage de code libre.
- `apps/dashboard/src/extensions/publication/` : `theme-code.tsx` ; `index.tsx` (routes), `style.css` modifiés.
- `apps/storefront/` : `src/theme/code.ts` ; `render.ts`, `published.ts`, `server.ts`, `types.ts`, manifeste et CSS du thème (1.3.0), tests modifiés.
- `infra/tests/s21/` : `theme-code.mjs`, `browser-theme-code.mjs` ; `verify.mjs`, `publication.mjs` (huit migrations), `harness.mjs`, `vendure-config.ts`, README modifiés.
- `docs/livraisons/S21/` : `ISOLATION.md`, ce compte rendu, raccordements, preuves.

Contrats S02 : aucun fichier modifié. Migration : une candidate, quatre tables. Dépendances npm : aucune. Prérequis de la recette : Deno 2.9.5 (à confirmer comme couche applicative). Checkout et mesure non modifiés.

## Jalon 6 — simulations et accès

- Secrets et cibles des tests d'évasion : valeur aléatoire créée par le test, PostgreSQL jetable du test, serveur témoin sur `127.0.0.1`. Aucun appel externe : les imports `npm:` et `jsr:` du contrôle positif sont dirigés vers le témoin.
- **Constructeur de recette** : `infra/tests/s21/vendure-config.ts` branche le bac à sable Deno sur `ThemeCodeService.builder` quand `S21_THEME_CODE_DENO` est renseigné, avec une durée maximale de 1,5 s au lieu de 5 s. Ce fichier est du code de test ; la variable n'est lue nulle part dans l'application.
- Playwright vient du cache npx local, hors dépôt. `node_modules` racine et Dashboard du worktree sont des liens symboliques vers le dépôt principal, non versionnés ; aucune installation.
- `node infra/tests/s11/verify.mjs` réécrit la preuve suivie de S11 : restaurée, copie dans `preuves/s11-integration.json`. `verify.txt`, `test-s11.txt`, `test-s12.txt` et `storefront-tests.txt` sont les lignes de résultat extraites des sorties.

## Jalon 6 — limites

- **Jalon non clos : isolation système non éprouvée, code libre désactivé.** Une seule couche existe : les permissions de Deno. Une faille de Deno ou de V8 donnerait au code proposé les droits du compte qui construit. Compte dédié, réseau coupé au niveau du système, cgroup ou micro-VM n'ont pu être ni construits ni testés depuis une mission (`sandbox-exec` y est refusé, Docker est absent).
- **Le parcours positif n'existe qu'en recette.** Un marchand ne peut ni construire, ni prévisualiser, ni approuver, ni publier de code libre.
- **En recette, la construction est lancée par le serveur commerce de test**, sur sa machine, et non par un worker jetable comme le prévoit l'architecture.
- **Point de raccordement en code** : `ThemeCodeService.builder`. Y brancher un constructeur demande de modifier la composition du serveur ; l'intégration doit refuser tout branchement sans frontière système éprouvée.
- **Capacité** : la borne est par processus serveur. Plusieurs instances du serveur auraient chacune leur file.
- **Lien symbolique** : Deno suit un lien présent dans le dossier lisible. La parade est un contrôle de l'hôte avant exécution ; elle suppose que le dossier de travail n'est accessible qu'au compte du serveur.
- **Mémoire et disque** mesurés par échantillonnage (10 ms et 100 ms) : un dépassement bref de quelques centaines de Mo reste possible avant l'arrêt. Processeur non limité pendant la durée permise.
- **Éprouvé sur macOS arm64 seulement**, avec Deno 2.9.5. Linux non testé ; la tentative FFI du test vise une bibliothèque macOS.
- **Portée du code** : il produit une feuille de style et l'habillage autour de l'en-tête, du contenu et du pied. Il ne modifie pas le rendu des blocs, des prix ni des produits, et ne reçoit aucune donnée de la boutique. Pas de TypeScript ni de paquets externes.
- **Le CSS approuvé peut masquer ou déplacer du contenu** de la boutique : c'est l'objet de l'aperçu et de l'approbation humaine. Aucune règle n'impose que l'approbateur soit une autre personne que l'auteur.
- **Comparaison de versions** : deux textes côte à côte, fichier par fichier, sans surlignage des lignes modifiées. L'aperçu s'ouvre sur le sommaire, sans comparaison côte à côte avec la version en ligne (elle existe dans l'écran Publication une fois le code approuvé).
- **Pas de bail d'édition** sur une proposition : deux auteurs sont départagés par la révision, le second doit recharger.
- **Feuille de style du code** servie depuis la mémoire du processus storefront qui a ouvert l'artefact (voir raccordement 29).
- **Défauts d'affichage relevés, non corrigés** : tailles de texte inégales entre le panneau « Code approuvé » et les autres ; ligne d'état d'une construction arrêtée trop appuyée et redondante avec son message.
- **Validation UI en attente** dans Responsively App : aucun créneau graphique pour cette tâche autonome. Écrans : `/dashboard/site/code` (code libre désactivé avec création de proposition, liste vide, liste), `/dashboard/site/code/<id>` (édition, construction réussie, aperçu, approuvé, construction arrêtée, comparaison de versions, lecture seule) ; storefront `/belgique/fr/notre-table` avec code de thème. Dimensions : 1440×900, 1024×768, 390×844, 360×800. Les captures Chromium ne remplacent pas cette recette.
- Non testés : Safari, appareils réels, lecteur d'écran, audit d'accessibilité, charge au-delà de 20 demandes simultanées.
- Hors périmètre : édition par conversation (jalon 5), exécution de code côté serveur de production, place de marché d'extensions (S72).

## Jalon 6 — ressources

`theme-code.mjs` et `verify.mjs` : sessions jetables `.data/s21-test-*` sur ports libres, services arrêtés en fin de test, dossiers supprimés après exécution. **Les ports 5102, 3102 et 5542 de la session B étaient occupés par une autre session** : aucun processus n'a été arrêté, et la recette graphique a été lancée avec `S21_FREE_PORTS=1` (session jetable, ports libres notés dans `preuves/ui-s21e/browser.json`, `portsFreed: true`). `.data/v2-s21-b/` n'a pas été utilisé.

---

# Jalon 5 (S21d) : édition par conversation

29 novembre 2026. Jalon 5 (S21d) : le marchand décrit une modification de page en langage courant, relit la proposition et ses différences avec la version actuelle, l'approuve, et elle est appliquée comme une nouvelle version par une action S12. **Le fournisseur livré est une simulation déterministe** : des règles locales interprètent quelques formulations françaises. Aucun modèle n'est appelé, aucun fournisseur n'est intégré ; l'écran, chaque proposition et ce compte rendu le disent. Le jalon 6 (édition de code) reste à réaliser.

| Traçabilité | Valeur |
|---|---|
| branche | `timon/task/e80d16cc-aaad-45b9-9ef9-6f59ef9ce39b` |
| base_sha | `eff93d7b49fc29e7ad1f9592856d867a83d55335` (`feat/integration/g2` : jalons 1 à 4 de S21, S20 et S22 intégrés) |
| répertoire | worktree Timon de la tâche |
| commits | un commit de livraison S21d sur la base (`git log eff93d7..HEAD`) |
| push | non effectué |
| destination_integration | intégrateur de la vague V2 (`feat/integration/g2`), puis `main` |
| tests | voir « Jalon 5 — vérifications » |
| raccordements | [RACCORDEMENTS.md](RACCORDEMENTS.md), section « Jalon 5 » (20 à 24) |
| limites | voir « Jalon 5 — limites » ; recette Responsively : **Validation UI en attente** |

## Jalon 5 — réalisation

**Fournisseur remplaçable (`apps/commerce/src/plugins/publication/edit-provider.ts`).** Le service ne connaît que l'interface `PageEditProvider` :

```ts
interface PageEditProvider {
  id: string; label: string;
  kind: 'simulated' | 'model';      // simulation locale ou modèle de langage
  billing: 'none' | 'paid';         // un fournisseur payant est refusé avant tout appel
  availability(): { available: true } | { available: false; reason: string };  // contrôle local, jamais d'appel
  propose(request: { instruction: string; languageCode: string; document: PageDocument }):
    Promise<{ document: PageDocument; explanation: string[]; unrecognized: string[] }>;
}
```

`assistantStatus` décide avant tout appel : aucun fournisseur (`missing`), fournisseur payant (`paid`), fournisseur qui se déclare indisponible (`unavailable`), ou disponible. Dans les trois premiers cas la demande est refusée (`PAGE_EDIT_PROVIDER_MISSING`, `_PAID`, `_UNAVAILABLE`) avec un message pour le marchand, et l'écran n'affiche pas le champ de demande. Le fournisseur se règle par l'option `editProvider` du plugin ; la composition principale n'en fournit aucun (raccordement 21).

**Simulation (`SimulatedPageEditProvider`, identifiant `simulation-regles-fr-1`).** Règles fixes, une instruction par ligne ou séparée par « ; » : titre (`Titre : « … »`), remplacement de texte (`Remplace « A » par « B »`, titre, paragraphes et textes alternatifs), ajout d'un paragraphe (au début, à la fin, après le bloc N), réécriture du paragraphe N, suppression d'un bloc, d'un paragraphe ou d'une image, déplacement d'un bloc, texte alternatif de l'image N. Même demande sur la même version : même proposition. Ce qui n'est pas compris est rendu au marchand (« Non appliqué ») ; une demande dont rien n'est compris n'enregistre rien (`PAGE_EDIT_NO_CHANGE`). **Ce n'est pas une intégration fournisseur.**

**Proposition versionnée (`edit.entity.ts`, table `page_edit_proposal`).** Une demande produit une proposition numérotée par page (1, 2, 3…), jamais une modification : demande, révision et version de base, empreinte de la version de base, document proposé (validé par les règles S11), son empreinte S11, diff, explication, parties non comprises, fournisseur, et l'**empreinte de la proposition** (SHA-256 de tout cela, dans un ordre fixe). Un déclencheur fige ces champs. Une nouvelle demande sur la page remplace les propositions encore en attente (`superseded`). États : `proposed`, `approved`, `applied`, `refused`, `superseded`.

**Diff (`edit-diff.ts`).** Blocs appariés par identifiant : ajouté, retiré, modifié (champs changés et différences mot à mot du texte ou du texte alternatif), déplacé (hors de la plus longue sous-suite commune), inchangé ; titre comparé mot à mot. L'écran affiche le texte retiré barré sur fond rouge pâle et le texte ajouté souligné sur fond vert pâle, avec les numéros de bloc avant → après.

**Approbation et application (`edit.service.ts`, `approvePageEdit`).** L'approbation porte l'empreinte de la proposition lue par le marchand :
1. droits `EditContent`, `ProposeOperations`, `ApproveOperations`, `ExecuteOperations` vérifiés **tous les quatre** (`ctx.userHasAllPermissions`, ET logique) avant toute écriture ; `ctx.userHasPermissions` de Vendure 3.8.0 applique un OU et laissait passer un membre privé d'un seul droit S12 (défaut relevé en revue, corrigé) ;
2. sous verrou de la proposition puis de la page : empreinte identique (`APPROVAL_BINDING_CHANGED` sinon), proposition ni remplacée ni refusée, révision et version de la page égales à celles de la proposition. Sinon la proposition passe en `refused` (`TARGET_VERSION_CHANGED`), ce refus est enregistré et rien n'est écrit ;
3. bail d'édition S11 : celui du marchand s'il le tient, sinon un bail pris pour l'application et rendu après ; page réservée par un autre éditeur : `EDIT_RESERVED`, rien n'est pris ;
4. dans la même transaction, action S12 sur la cible `content-page` (version cible = révision de base, `payload` = version de base, jeton du bail, document proposé, brouillon), clé d'effet `page-edit-proposal:<id>`, `changeRef` = empreinte de la proposition, puis approbation S12 de son `bindingDigest` (valable dix minutes) ;
5. exécution par `executeFromApi` : l'adaptateur S11 de G1 revérifie droits, canal, langue, révision, version et bail sous verrou, puis écrit la version ; l'action, son résultat et ses événements S12 sont validés ensemble ;
6. la proposition note l'action, l'approbation, la preuve (`content-version:<page>:<version>`) et la version créée.

La nouvelle version est un **brouillon** : ni validée, ni sélectionnée, ni publiée. Rejouer l'approbation reprend la même proposition et la même action : jamais une deuxième version.

**Administration (`apps/dashboard/src/extensions/publication/conversation.tsx`).** Entrée « Modifier par conversation » : liste des pages, puis pour une page la version actuelle avec ses blocs numérotés, l'encart du fournisseur (« Simulation déterministe » ou raison de l'indisponibilité), le champ de demande et les formulations comprises, puis les propositions (la plus récente ouverte) : demande, explication, non appliqué, diff, empreintes, « Approuver et appliquer » avec confirmation, « Écarter », trace S12 (action, approbation, preuve), rendu privé de la version créée. Une proposition approuvée mais non terminée propose « Reprendre l'application ». Un membre sans les droits S12 consulte et demande, sans bouton d'application.

## Jalon 5 — critères de réussite

| Critère | Preuve (`preuves/conversation.json`, `preuves/ui-s21d/`) |
|---|---|
| Demande → proposition → diff → approbation → nouvelle version dans le rendu privé, avec la trace S12 | proposition n° 2 (même demande que n° 1, même document : simulation déterministe) ; version 2 écrite avec l'empreinte S11 exacte du document proposé, en brouillon ; action S12 `succeeded`, `changeRef` = empreinte de la proposition, approbation unique, événements `operations.proposed`, `approved`, `succeeded` ; bail `acquired` puis `released` ; rendu privé par le storefront (303, 303, 303, 200) avec le nouveau titre et les deux textes ; adresse publique toujours 404 |
| La demande ne modifie pas la page | révision, version et bail inchangés, aucune action S12 avant l'approbation |
| Approbation liée au contenu exact | empreinte fausse : `APPROVAL_BINDING_CHANGED` ; proposition remplacée : `PROPOSAL_SUPERSEDED` ; aucune action créée ; modification du document, suppression et retour d'état refusés en SQL par le déclencheur |
| Page modifiée par un autre éditeur après la proposition | bail tenu par l'autre éditeur : `EDIT_RESERVED`, proposition toujours en attente ; après sa version : `TARGET_VERSION_CHANGED`, proposition `refused`, aucune action, sa version reste la dernière ; nouvel essai : `PROPOSAL_REFUSED` |
| Page modifiée entre l'approbation et l'exécution | arrêt après l'approbation, bail expiré, autre éditeur : l'action S12 est bloquée (`operations.blocked`, retour en `awaiting_approval`), proposition `refused`, rien n'est écrasé |
| Approbation rejouée : une seule version | rejouée après application : même action, même version ; trois approbations simultanées : une action, une version (réponses `applied`, `approved` en cours, `applied`) |
| Action relancée après crash : une seule version | `SIGKILL` après l'approbation (action `queued`, aucune version), dans la transaction S12 après l'écriture S11 (annulée, aucune version) et après l'exécution (version présente, proposition encore `approved`) : chaque reprise donne exactement une version et un seul `operations.succeeded` |
| Utilisateur sans permission : refus serveur | lecteur : demande `FORBIDDEN` ; éditeur sans droits S12, lecteur, anonyme : approbation `FORBIDDEN` ; quatre membres privés d'un seul droit (`ProposeOperations`, `ApproveOperations`, `ExecuteOperations` ou `EditContent`) : approbation `FORBIDDEN`, et après chaque refus aucune action, approbation, événement S12, bail, version ni changement de la page ou de la proposition (comparaison complète avant/après) ; ce cas échoue si l'on remet le contrôle en OU ; même marchand sur un autre canal et membre d'un autre canal : refusés ; aucune version, action ni bail pris |
| Fournisseur absent ou payant : message avant tout appel | `missing` : `PAGE_EDIT_PROVIDER_MISSING` ; `paid` : `PAGE_EDIT_PROVIDER_PAID`, le journal d'appel du fournisseur payant fictif n'existe pas ; aucune proposition enregistrée ; écran sans champ de demande |
| Écrans aux quatre dimensions | 36 captures Chromium (`preuves/ui-s21d/`), débordement horizontal nul, aucune erreur de page ; **Validation UI en attente** dans Responsively |

## Jalon 5 — vérifications

| Commande | Résultat | Preuve |
|---|---|---|
| `npm run typecheck` (commerce, Dashboard, storefront) | réussi | `preuves/typecheck.txt` |
| `npm run build` (avec `ECOM_SESSION_FILE` de la session `v2-s21-b`) | réussi | `preuves/build.txt` |
| Build Dashboard composé S21 (`npx vite build --config infra/tests/s21/vite.config.mts`) | réussi | `preuves/dashboard-build-s21.txt` |
| `npx tsc -p infra/tests/s21/tsconfig.json` | réussi | — |
| `npm run test:s21` : `verify.mjs`, `publication.mjs`, `conversation.mjs`, API Vendure, PostgreSQL et storefront réels | **18/18**, **13/13**, **14/14** ; huit migrations appliquées, aucune requête de schéma restante | `preuves/verify.txt`, `preuves/integration.json`, `preuves/publication.json`, `preuves/conversation.json` |
| `npm run test:s11` (non-régression) | **19/19** | `preuves/test-s11.txt`, `preuves/s11-integration.json` |
| `npm run test:s12` (non-régression) | **17/17** | `preuves/test-s12.txt` |
| `npm run test:storefront` | **20/20** | `preuves/storefront-tests.txt` |
| Itération 2 (correction des droits) : `npx tsc --noEmit` commerce, `npx tsc -p infra/tests/s21/tsconfig.json`, `node infra/tests/s21/conversation.mjs` | réussi, réussi, **14/14** (cas « Droits » étendu) ; contre-épreuve avec l'ancien contrôle en OU : échec « aucune écriture sans ExecuteOperations » ; build, S11, S12, storefront et recette Chromium non rejoués (modification limitée à `authorize()` de `edit.service.ts`) | `preuves/conversation.json` |
| `infra/tests/s21/browser-conversation.mjs`, Chromium isolé, ressources v2-s21-b, base neuve | **8 parcours, 36 captures**, débordement nul, aucune erreur de page, ports libérés | `preuves/ui-s21d/browser.json`, `preuves/ui-s21d/*.png` |

Parcours graphiques : liste des pages ; page sans proposition ; demande et diff ; confirmation ; application, trace et rendu privé de la version créée ; demande partielle ; conflit avec un autre éditeur ; membre sans droits d'approbation ; fournisseur absent ; fournisseur payant.

Trois défauts trouvés par ces vérifications et corrigés : la simulation gardait les espaces intérieurs des guillemets français dans le texte cherché (« soufflée à la main » devenait « souffléeà la bouchedans ») ; `hasPermissions` du Dashboard accepte un seul des droits listés, donc le bouton d'approbation apparaissait pour un membre sans droits S12 (le serveur refusait) ; libellé « bloc 1 → 1 » pour un bloc resté en place.

## Jalon 5 — chemins

- `apps/commerce/src/plugins/publication/` : `edit-provider.ts`, `edit-diff.ts`, `edit.entity.ts`, `edit.service.ts`, `migrations/1795989252468-PageEditProposals.ts` (candidate) ; `publication.plugin.ts` (résolveur, schéma, entité, import d'`OperationsPlugin`), `publication.service.ts` (options) modifiés.
- `apps/dashboard/src/extensions/publication/` : `conversation.tsx` ; `index.tsx` (routes), `style.css` modifiés.
- `infra/tests/s21/` : `conversation.mjs`, `browser-conversation.mjs` ; `vendure-config.ts`, `harness.mjs`, `verify.mjs`, `publication.mjs`, README modifiés.
- `docs/livraisons/S21/` : ce compte rendu, raccordements, preuves.

Storefront : aucun changement (le rendu privé existant affiche la nouvelle version). Contrats S02 : aucun changement ; la proposition S12 utilise le contrat `Action` existant. Migration : une candidate, une table. Dépendances : aucune.

## Jalon 5 — simulations et accès

- **Fournisseur simulé** : `SimulatedPageEditProvider`, règles déterministes. Aucune sortie de modèle, aucun appel réseau, aucun coût. Il démontre la chaîne proposition → diff → approbation → action, pas la qualité d'un modèle ni une intégration fournisseur.
- **Fournisseur payant fictif** (`RecipePaidProvider`, configuration de recette) : il n'existe que pour prouver le refus avant appel ; il écrit dans un journal s'il est appelé.
- **Interruptions** : `onEditStep` et l'enveloppe de l'adaptateur de contenu ne sont posées que par la configuration de recette, qui tue le processus (`SIGKILL`) à l'étape demandée.
- **Expiration du bail** forcée en SQL, comme dans S11 et les jalons précédents.
- Playwright vient du cache npx local, hors dépôt. `node_modules` racine et Dashboard du worktree sont des liens symboliques vers le dépôt principal, non versionnés ; aucune installation.
- `npm run test:s11` réécrit la preuve suivie de S11 : restaurée (`git checkout HEAD -- docs/livraisons/S11/preuves/integration.json`), copie dans `preuves/s11-integration.json`.

## Jalon 5 — limites

- **Validation UI en attente** dans Responsively App : aucun créneau graphique pour cette tâche autonome. Écrans à vérifier : `/dashboard/conversation` et `/dashboard/conversation/<id>` (page sans proposition, proposition et diff, confirmation, application et trace, rendu privé, demande partielle, conflit, membre sans droits, fournisseur absent, fournisseur payant). Dimensions : 1440×900, 1024×768, 390×844, 360×800. Les captures Chromium ne remplacent pas cette recette.
- **Aucun fournisseur réel** : choisir, raccorder et budgéter un modèle reste hors périmètre. Un fournisseur payant est refusé ; l'autoriser demandera de passer son appel par une connexion et un budget S12.
- La « conversation » est une suite de demandes indépendantes : chaque demande part de la dernière version de la page, pas de la proposition précédente. Il n'y a pas de dialogue de clarification.
- Pages S11 seulement : navigation, articles, médias et thème ne s'éditent pas par conversation.
- La version créée est un brouillon : la valider, la sélectionner et la publier restent les gestes S11 et S21c.
- Une approbation interrompue garde le bail d'édition pris pour l'application jusqu'à son expiration (cinq minutes) ; la reprise le réutilise. Une approbation S12 expire après dix minutes : au-delà, l'application est refusée (`APPROVAL_EXPIRED`) et il faut une nouvelle demande.
- Pendant des approbations simultanées, une réponse peut être « approuvée, application en cours » ; l'écran invite à recharger.
- Une proposition dont le texte dépasse 64 Ko sous forme canonique ne peut pas devenir une action S12 (`PAGE_EDIT_TOO_LARGE`) ; non éprouvé par un test.
- La langue de l'action est celle de la page ; elle doit faire partie des langues du canal (contrôle S12). Quand la langue de la requête d'administration diffère de celle de la page, le service recrée un contexte dans la langue de la page : ce chemin n'est pas couvert par un test (les pages de la recette sont en français, langue de la requête).
- Non testés : Safari, appareils réels, lecteur d'écran, charge.
- Hors périmètre : édition de code (jalon 6), agents SEO.

## Jalon 5 — ressources

`verify.mjs`, `publication.mjs` et `conversation.mjs` : bases jetables `.data/s21-test-*` sur ports libres, services arrêtés en fin de test ; `conversation.mjs` supprime sa session. `browser-conversation.mjs` : `.data/v2-s21-b/` avec API 4102, administration 5102, storefront 3102, PostgreSQL 5542, libres au démarrage ; services arrêtés et ports libérés à la fin (`portsFreed: true`). La base `v2-s21-b` est conservée, arrêtée. Aucun processus d'une autre session n'a été arrêté.

---

# Jalons 3 et 4 (livrés précédemment)

Branche d'origine `timon/task/5a540773-7f9e-4448-af61-6d71031f0eb8`, base `183cf6257d3eb153d66cd6fbd8237d781719f92e`. Depuis le jalon 6 : thème `boutique@1.3.0`, huit migrations attendues par les tests.

## Jalons 3 et 4 — réalisation

**Modèle (`apps/commerce/src/plugins/publication/release.entity.ts`).** Quatre tables par canal :

| Table | Rôle | Protection |
|---|---|---|
| `site_artifact` | Artefact : texte du manifeste, empreinte SHA-256 de ce texte, empreinte de la sélection, version du thème, références de vérification | déclencheur : ni `UPDATE` ni `DELETE` |
| `site_publication` | Une ligne par bascule du pointeur (publication ou retour arrière) : révision, artefact, publication précédente, auteur, document du contrat `Publication`, preuve | déclencheur : ni `UPDATE` ni `DELETE` |
| `site_publication_pointer` | Le pointeur publié du canal (révision, publication désignée) et son bail (détenteur, jeton, expiration) | clé étrangère vers la publication, contrainte d'état |
| `site_publication_lease_event` | Journal des baux de publication | déclencheur |

**Artefact (`artifact.ts`, `ReleaseService.collect`).** Un artefact fige ce que le canal publierait : la version sélectionnée de chaque page S11, et la dernière version validée de la navigation « principale », des réglages « boutique », des articles et des médias qu'ils utilisent. Le manifeste (`site-artifact-1`) est construit dans un ordre fixe : la même sélection avec le même thème donne le même texte, donc la même empreinte et le même artefact. Il ne contient ni prix, ni stock, ni nom de produit : le storefront les lit au catalogue à chaque rendu. La construction échoue (`PUBLICATION_BUILD_FAILED`, liste des points dans `extensions.issues`) si un produit ou une image référencés ont disparu, si un lien de navigation pointe vers une page non sélectionnée ou un article non validé, si deux articles portent la même adresse, si la sélection est vide, si le thème du storefront ne sait pas rendre un schéma ou si le storefront ne répond pas. Elle ne touche jamais le pointeur.

**Bascule (`ReleaseService.publish`, `rollback`, `switch`).** Une seule transaction PostgreSQL, sous le verrou de ligne du pointeur :
1. révision attendue du pointeur (`TARGET_VERSION_CHANGED` sinon) et bail du membre (`EDIT_LEASE_LOST` sinon) ;
2. empreinte de l'artefact recalculée sur le texte stocké (`PUBLICATION_ARTIFACT_CORRUPT` sinon) ;
3. pour une publication : la sélection actuelle est relue, pages et entrées verrouillées en partage, et comparée à celle de l'artefact (`TARGET_VERSION_CHANGED` si un éditeur a sélectionné ou validé autre chose depuis la construction) ; les références sont revérifiées ;
4. point de protection S51 : chaque page dont la version publiée changerait passe par `ContentProtection.assertEditable`, sous verrou (`EDIT_RESERVED` si une expérience la protège) ;
5. écriture de la ligne `site_publication` (document du contrat `Publication` validé par le validateur S12, preuve), du pointeur, et de l'événement durable dans le journal S12 (`appendEvent`, identifiant `publication-switch:<canal>:<révision>`, type `site.published` ou `site.rolled_back`).

L'artefact n'est jamais reconstruit par une bascule. Un retour arrière crée une nouvelle ligne de publication qui désigne l'artefact d'une publication antérieure ; il n'écrit dans aucune table de contenu ni de commerce, et la sélection en cours reste telle quelle (l'administration signale alors que du contenu n'est pas en ligne).

**Droits et bail.** Nouvelle permission `PublishSite`, exigée pour réserver, construire, publier et revenir en arrière ; consulter l'état, l'historique et les comparaisons demande `ReadContent`. Le bail de publication (cinq minutes, jeton croissant, renouvelable) suit les règles des baux S11 : un seul membre à la fois, un bail expiré ou repris ne peut plus rien écrire.

**API.** Admin : `sitePublication`, `compareSiteArtifacts`, `issueArtifactPreview`, `acquirePublicationLease`, `renewPublicationLease`, `releasePublicationLease`, `buildSiteArtifact`, `publishSiteArtifact`, `rollbackSitePublication`. Shop (appelée par le serveur du storefront) : `publishedSite(market)` donne où en est le pointeur d'un marché et la révision du catalogue ; `publishedArtifact(market, artifactId)` ne sert que l'artefact actuellement désigné, jamais un candidat ni un artefact remplacé ; `storefrontArtifactPreview` rend un artefact en privé avec la même liaison à la session d'administration que les aperçus des jalons 1 et 2.

**Storefront (`apps/storefront/`).** Adresses publiques `/<marché>/<langue>/…` : sommaire, pages (`/<adresse>`), articles (`/blog/<adresse>`), produits référencés par le contenu publié (`/produits/<adresse>`). Le marché est le code du canal sans accents (`belgique`, `etats-unis`). Le pointeur est lu à chaque requête : une publication ou un retour arrière s'applique à la requête suivante. Le storefront revérifie l'empreinte de l'artefact reçu avant tout rendu. Thème `boutique@1.2.0` : lien vers le sommaire, choix de langue, listes du sommaire, mention « Commande en ligne bientôt disponible » (le parcours d'achat S20 n'est pas raccordé).

**Cache (`apps/storefront/src/cache.ts`).** Clé = tableau JSON, dans un ordre fixe, des dimensions de S02 : boutique, marché, canal, langue, devise, publication, artefact, page, version de page, expérience, version d'expérience, variante, audience, révision du catalogue, plus l'identité du thème. Expérience et variante valent `none`, l'audience `public`. La révision du catalogue est un condensat calculé par l'API sur les produits, variantes, traductions, prix, stocks et taux du canal : un prix ou un stock modifié change la clé. À chaque changement de publication observé pour un marché, ses rendus et son artefact précédents sont retirés. Les aperçus privés ne passent pas par ce cache (`private, no-store`). Chaque réponse publique nomme sa provenance : `X-Cache`, `X-Publication`, `X-Artifact`, `X-Cache-Partition`, `X-Cache-Key`.

**Administration (`apps/dashboard/src/extensions/publication/release.tsx`).** Entrée « Publication » dans « Boutique et contenu » : état (version en ligne, contenu non publié, points qui bloquent la construction), réservation, construction, comparaison (tableau des différences version par version, puis rendu en ligne et rendu privé du candidat côte à côte ou séparément, sur l'adresse choisie), publication avec confirmation, historique et retour arrière avec comparaison préalable. Chaque refus dit que rien n'a été publié et quoi faire ensuite. Un membre sans `PublishSite` consulte et compare sans aucun bouton d'action.

## Jalons 3 et 4 — critères de réussite

| Critère | Preuve (`preuves/publication.json`) |
|---|---|
| Échec de construction provoqué : pointeur inchangé | produit supprimé après sélection, puis storefront arrêté : `PUBLICATION_BUILD_FAILED` deux fois ; pointeur, nombre d'artefacts, publications et événements identiques ; boutique toujours servie depuis l'artefact précédent |
| Interruption avant la bascule | `SIGKILL` de l'API une fois les écritures faites et la transaction non validée : au redémarrage, même pointeur sur un artefact dont le texte correspond à l'empreinte, aucune ligne de publication ni événement ajoutés ; la même demande renvoyée passe une fois |
| Interruption après la bascule | `SIGKILL` juste après la validation : au redémarrage, pointeur sur le nouvel artefact complet, événement présent une fois ; la demande renvoyée est refusée (`TARGET_VERSION_CHANGED`) et rien n'est dupliqué ; sur tout l'historique, un événement par bascule, ni plus ni moins |
| Deux marchés et deux versions réellement rendus, aucun mélange | 72 requêtes réelles (Belgique fr et en en EUR, États-Unis en en USD ; sommaire, page, produit ; deux passages), avec publication, changement de prix et retour arrière : aucune réponse ne montre le contenu, le prix, la devise, la version ou le cadre d'un autre contexte |
| Le test échoue si les clés sont mélangées | le même contrôle, sur l'API réelle avec quatre clés fautives (marché, langue, révision du catalogue ou page ignorés), détecte 48, 32, 8 et 48 fuites ; même épreuve dans les tests du storefront |
| Aucun contenu privé | page jamais sélectionnée et brouillons absents de toutes les adresses ; candidat construit non servi par la Shop API ; aperçu du candidat refusé sans le cookie lié à la session (`401`) et jamais mis en cache |
| Retour arrière : commandes et paiements identiques | une commande réelle payée (paiement fictif de Vendure) ; nombre de lignes et condensat de `order`, `order_line`, `payment`, `refund`, `shipping_line`, `surcharge`, `order_modification`, `fulfillment`, `stock_movement`, `customer`, `address` identiques avant et après |
| Retour arrière : historique du contenu inchangé | même comparaison sur `content_page`, `content_revision`, `content_lease_event`, `site_entry`, `site_entry_version`, `site_lease_event` ; aucun artefact reconstruit |
| Refus sans permission | éditeur sans `PublishSite`, membre d'un autre canal et anonyme : `FORBIDDEN` sur les quatre actions, aucun artefact, publication ni événement |
| Conflit de version | sélection changée après la construction ; révision du pointeur dépassée (publication et retour arrière) ; deux publications simultanées : une seule bascule |
| Bail expiré | sans bail, bail expiré, bail repris par un autre membre : `EDIT_LEASE_LOST` ; bail tenu par un autre : `EDIT_RESERVED` ; journal des baux |
| Point de protection S51 | page protégée par la **simulation** de recette : publication et retour arrière refusés (`EDIT_RESERVED`), pointeur inchangé ; protection levée : publication acceptée, page contrôlée notée dans la preuve |
| Écrans aux quatre dimensions | 52 captures Chromium (`preuves/ui-s21c/`) ; **Validation UI en attente** dans Responsively |

## Jalons 3 et 4 — vérifications

| Commande | Résultat | Preuve |
|---|---|---|
| `npm run typecheck` (commerce, Dashboard, storefront) | réussi | `preuves/typecheck.txt` |
| `npm run build` (avec `ECOM_SESSION_FILE` de la session `v2-s21-b`) | réussi | `preuves/build.txt` |
| Build Dashboard composé S21 (`npx vite build --config infra/tests/s21/vite.config.mts`) | réussi | `preuves/dashboard-build-s21.txt` |
| `npx tsc -p infra/tests/s21/tsconfig.json` | réussi | — |
| `npm run test:storefront` | **20/20** (14 des jalons 1 et 2, 6 nouveaux) | `preuves/storefront-tests.txt` |
| `npm run test:s21` : `verify.mjs` puis `publication.mjs`, API Vendure, PostgreSQL et storefront réels | **18/18** puis **13/13** ; sept migrations appliquées, aucune requête de schéma restante | `preuves/verify.txt`, `preuves/integration.json`, `preuves/publication.json` |
| `npm run test:s11` (non-régression) | **19/19** | `preuves/test-s11.txt`, `preuves/s11-integration.json` |
| `npm run test:s12` (non-régression) | **17/17** | `preuves/test-s12.txt` |
| `infra/tests/s21/browser-release.mjs`, Chromium isolé, ressources v2-s21-b, base neuve | **6 parcours, 52 captures**, débordement horizontal nul, aucune erreur de page, images chargées | `preuves/ui-s21c/browser.json`, `preuves/ui-s21c/*.png` |

Les treize scénarios de `publication.mjs` : démarrage ; contenu préparé et rien de public ; refus sans permission ; bail ; première publication (contrat, preuve, événement, boutique servie) ; aperçu privé du candidat et comparaison ; cache deux marchés et retour arrière avec commandes ; clés mélangées détectées ; échec de construction ; conflit de version ; point de protection S51 simulé ; interruption avant la bascule ; interruption après la bascule.

La recette graphique passe par l'administration Vite (5102) : état initial, réservation, construction, rendu privé du candidat, première publication, contenu modifié puis comparaison (trois différences, deux rendus distincts vérifiés dans les cadres), deuxième publication, retour arrière, construction impossible, conflit de version, bail expiré, lecture seule, puis sommaire, page, article et produit de la boutique publiée. Les captures montrent l'écran entier à la largeur indiquée (l'administration défile dans son propre conteneur ; la hauteur de capture est notée dans `browser.json`). Deux défauts vus sur les captures ont été corrigés puis vérifiés : étiquette « En ligne » étirée sur toute la largeur de l'historique ; candidat déjà publié une fois annoncé « non publié » après un retour arrière (« pas en ligne »).

## Jalons 3 et 4 — manifestes des artefacts locaux

`publication.mjs` écrit le manifeste de chaque artefact de sa session dans `preuves/artefacts/artifact-<n>.json` et leur index dans `preuves/publication.json` (`artifacts` : empreinte, empreinte de la sélection, version du thème, nombre d'adresses, références de vérification, publications qui l'ont servi). Dernière exécution : huit artefacts ; `artifact-1` (Belgique, première version) a été servi par six publications, dont cinq retours arrière ; `artifact-2` est celui des États-Unis ; `artifact-4` a été construit puis refusé à la publication (sélection changée) et n'a jamais été servi. Ces fichiers sont régénérés à chaque exécution ; les identifiants dépendent de la base jetable.

## Jalons 3 et 4 — chemins

- `apps/commerce/src/plugins/publication/` : `release.entity.ts`, `release.service.ts`, `artifact.ts`, `migrations/1795986493729-SiteRelease.ts` (candidate) ; `publication.plugin.ts`, `publication.service.ts`, `preview-grant.ts` modifiés.
- `apps/dashboard/src/extensions/publication/` : `release.tsx` ; `index.tsx` (route), `style.css` modifiés.
- `apps/storefront/` : `src/cache.ts`, `src/published.ts`, `test/published.test.ts`, `test/leaks.ts` ; serveur, client API, types, thème (manifeste 1.2.0, rendu, CSS, libellés), README modifiés.
- `infra/tests/s21/` : `publication.mjs`, `browser-release.mjs` ; `verify.mjs`, `harness.mjs`, `server.cjs`, `vendure-config.ts`, README modifiés.
- `docs/livraisons/S21/` : ce compte rendu, raccordements, preuves.

Contrats S02 : aucun fichier modifié ; un amendement est proposé (raccordement 15). Migration : une candidate, quatre tables. Dépendances : aucune. Checkout et mesure non modifiés.

## Jalons 3 et 4 — simulations et accès

- **S51 est simulé.** `infra/tests/s21/vendure-config.ts` installe, pour la recette seulement, un registre réduit à la table `s21_simulated_s51_protection`. Il prouve que le point de protection est appelé avant toute bascule ; ce n'est pas un moteur d'expériences. En production, `ContentProtection` reste l'implémentation S11 qui accepte tout.
- **Paiement fictif.** La commande du test utilise `dummyPaymentHandler` de Vendure, ajouté à la configuration de recette : commande et paiement sont de vraies lignes locales, sans prestataire.
- **Interruptions.** L'option `onReleaseStep` du plugin n'est renseignée que par la configuration de recette, qui tue le processus (`SIGKILL`) à l'étape demandée par `S21_KILL_AT`.
- **Expiration du bail** forcée en SQL, comme dans S11 et les jalons précédents.
- Les quatre « clés fautives » sont des fonctions de test injectées dans un storefront lancé par le test ; le storefront réel n'a pas de réglage qui affaiblit sa clé.
- Playwright vient du cache npx local, hors dépôt (`PLAYWRIGHT_MODULE`). `node_modules` racine et Dashboard du worktree sont des liens symboliques vers le dépôt principal, non versionnés ; aucune installation.
- `npm run test:s11` réécrit la preuve suivie de S11 : restaurée (`git checkout HEAD -- docs/livraisons/S11/preuves/integration.json`), copie dans `preuves/s11-integration.json`. `preuves/verify.txt`, `test-s11.txt` et `test-s12.txt` sont les lignes de résultat extraites des sorties, pas les sorties brutes.

## Jalons 3 et 4 — limites

- **Validation UI en attente** dans Responsively App : aucun créneau graphique attribué pour cette tâche autonome. Écrans à vérifier : `/dashboard/publication` (état initial, réservation, construction, comparaison avec les deux rendus et le sélecteur d'adresse, publication, historique, comparaison avant retour arrière, retour arrière, construction impossible, conflit de version, bail expiré, lecture seule) ; storefront `/belgique/fr`, `/belgique/fr/notre-table`, `/belgique/fr/blog/une-carafe-soufflee`, `/belgique/en/produits/carafe-soufflee`. Dimensions : 1440×900, 1024×768, 390×844, 360×800. Les captures Chromium ne remplacent pas cette recette.
- **Publication locale seulement** : aucun domaine, aucun déploiement, aucun CDN. Le cache est en mémoire, dans le processus du storefront ; il se vide au redémarrage et n'est pas partagé entre plusieurs processus. Les réponses publiques portent `Cache-Control: no-cache`.
- **Une requête API par page servie** pour lire le pointeur et la révision du catalogue, y compris quand le rendu vient du cache. C'est ce qui rend la publication et le retour arrière immédiats ; un cache du pointeur demanderait une invalidation poussée par l'API.
- La **révision du catalogue** est celle du canal entier : tout changement de prix ou de stock du marché invalide tous ses rendus. Promotions, prix par groupe de clients, panier et session ne sont pas rendus : l'audience est toujours `public`.
- Le **contrat `Publication`** nomme une page ; une publication de site couvre toute la sélection du canal. Le document enregistré est valide pour le schéma actuel avec `page.kind = SiteSelection` ; un amendement est proposé.
- Le point de protection S51 porte sur les **pages** dont la version publiée change. Navigation, articles, médias et thème n'ont pas de point de protection (déjà signalé au jalon 2).
- Pas de sélection explicite pour navigation, thème, articles et médias : c'est leur **dernière version validée** qui est publiée. Une seule navigation (« principale ») et un seul jeu de réglages (« boutique ») par canal.
- Le **parcours d'achat S20 n'est pas raccordé** : la boutique publiée affiche prix et stocks, sans panier. Les pages produit n'existent que pour les produits référencés par le contenu publié.
- L'adresse d'un marché est dérivée du code du canal ; deux canaux qui donneraient la même adresse sont refusés à la publication. Le rattachement d'un domaine à un marché reste à décider.
- La publication simultanée par deux membres est couverte par le verrou du pointeur ; le changement de sélection **pendant** la transaction de bascule est couvert par les verrous en partage, relus mais non éprouvés par un test de concurrence dédié.
- Les événements `site.published` et `site.rolled_back` sont écrits dans le journal S12 ; aucun consommateur ne les lit encore.
- Non testés : Safari, appareils réels, audit d'accessibilité complet, lecteur d'écran, charge.
- Hors périmètre de ces jalons : édition par conversation (jalon 5) ; l'édition de code (jalon 6) est décrite en tête.

## Jalons 3 et 4 — ressources

`verify.mjs` et `publication.mjs` : bases jetables `.data/s21-test-*` sur ports libres, services arrêtés en fin de test ; ces dossiers ont été supprimés à la main après la dernière exécution (les scripts ne les effacent pas). `browser-release.mjs` : `.data/v2-s21-b/` avec API 4102, administration 5102, storefront 3102, PostgreSQL 5542, libres au démarrage ; services arrêtés et ports vérifiés libres à la fin (`portsFreed: true`). La base `v2-s21-b` est conservée, arrêtée ; la recette graphique part d'une base vide et demande de supprimer ce dossier pour être rejouée. Aucun processus d'une autre session n'a été arrêté.

---

# Jalon 2 (livré précédemment)

Branche d'origine `timon/task/6b1f03e8-ff2b-414e-bf78-e962cfeb5088`, base `711511379f32bdca06307f95541f931d1c8ef5b5`. Depuis le jalon 3 : thème `boutique@1.2.0`, sept migrations attendues par `verify.mjs`, et le rendu privé reste celui des dernières versions (la publication, elle, prend les versions sélectionnées ou validées).

## Jalon 2 — réalisation

**Modèle (`apps/commerce/src/plugins/publication/site.entity.ts`, `site-document.ts`).** Une entrée de site (`site_entry`) par navigation, article, média ou réglages de thème d'un canal, avec la même mécanique que `content_page` : `revision` pour la détection de conflit, `headVersion`, bail (`leaseHolder`, `fencingToken`, `expiresAt`) et journal de baux (`site_lease_event`). Chaque enregistrement crée une version immuable (`site_entry_version` : document, empreinte, schéma `site-<type>-1`, état brouillon ou validée, avertissements de traduction), protégée en base par déclencheur comme les versions S11.

**Une seule source par version.** Les documents ne contiennent que des identifiants : la navigation pointe vers des pages S11 (une par langue), des articles ou des produits ; l'article et le thème pointent vers des médias ; le média pointe vers une image de la bibliothèque Vendure. Aucun titre, adresse, texte alternatif, prix ni stock n'est recopié. Le rendu résout chaque référence au moment de l'affichage et liste dans son pied les versions utilisées (navigation, réglages, médias).

**Documents par type.**

| Type | Contenu versionné | Contrôles |
|---|---|---|
| Navigation | 20 liens au plus : libellé par langue, cible page (une page S11 par langue), article ou produit | page absente ou d'une autre langue, article absent, produit supprimé ou hors canal : bloquant ; libellé ou page manquant dans une langue du canal, article lié non traduit : signalé |
| Article | couverture (média), puis par langue : adresse, titre, chapô, blocs texte, média, produit | média ou produit absent : bloquant ; adresse déjà prise dans la langue : bloquant ; langue du canal absente : signalé |
| Média | image de la bibliothèque, texte alternatif et légende par langue | image absente du canal ou non image : bloquant ; langue absente : signalé |
| Thème | accent (`encre`, `foret`, `terre`, `prune`), typographie (`sans`, `serif`), logo (média), pied de page par langue | logo absent : bloquant ; valeur hors des préréglages : refusée ; langue absente : signalé |

Les langues attendues sont celles du canal (`availableLanguageCodes`) ; une langue hors canal est refusée. Les réglages du thème sont des préréglages implémentés par le thème : aucune couleur ni CSS libre ne passe dans le contenu, ce qui garde la CSP du storefront sans style en ligne.

**API Admin (`publication.plugin.ts`, `site.service.ts`).** `siteEntries`, `siteEntry`, `checkSiteDocument` (droit `ReadContent`) ; `createSiteEntry`, `acquireSiteLease`, `renewSiteLease`, `releaseSiteLease`, `saveSiteVersion` (droit `EditContent`) ; `issueArticlePreview` (droit `ReadContent`). Droits et canal suivent S11. Règles d'écriture :
- `checkSiteDocument` renvoie la liste des constats (code, chemin, langue, message, bloquant) sans rien écrire : c'est le signalement avant enregistrement ;
- création ou enregistrement avec un constat bloquant : refus `SITE_LINK_BROKEN`, `SITE_MEDIA_MISSING` ou `SITE_SLUG_TAKEN`, constats dans `extensions.issues`, aucune ligne écrite ;
- traduction manquante : brouillon accepté (constats gardés dans la version), validation refusée `SITE_TRANSLATION_MISSING` ;
- révision dépassée `TARGET_VERSION_CHANGED`, bail tenu par un autre `EDIT_RESERVED`, bail perdu ou remplacé `EDIT_LEASE_LOST`, toujours sous verrou de ligne PostgreSQL.

**Rendu privé.** L'autorisation d'aperçu porte désormais `kind` (`page` ou `article`) et `languageCode`. L'aperçu d'une page S11 reçoit en plus le cadre du site (`site`) : navigation « principale » et réglages « boutique » du canal dans leur dernière version, résolus dans la langue de la page, avec l'état de chaque lien (`ok`, `broken`, `untranslated`) et les médias utilisés. L'aperçu d'un article rend une version dans une langue choisie, avec le même échange lié à la session d'administration que le jalon 1 ; une révision dépassée ne rend rien (`stale`). Les liens de navigation mènent aux adresses de la future boutique publiée (`/fr/<page>`, `/fr/blog/<article>`, `/fr/produits/<produit>`), qui répondent 404 tant que rien n'est publié.

**Storefront et thème.** Thème `boutique@1.1.0` : il déclare les schémas `local-preview-1` et `site-article-1`, les réglages `site-theme-1` et ses préréglages. En-tête avec logo et navigation, accent et typographie par classes, chapô et couverture d'article, pied de page traduit. Lien cassé ou non traduit : non affiché, avertissement dans le bandeau d'aperçu. Article sans la langue demandée : `422` « Traduction EN manquante », aucun texte d'une autre langue. Réglage inconnu du thème : présentation par défaut et avertissement.

**Connexion S20.** `apps/storefront/src/checkout.ts` prépare les requêtes du parcours d'achat (`addItemToOrder`, `checkoutQuote`, `reserveCheckout`) et le contexte de marché. L'aperçu ne les appelle pas : le bloc produit affiche « Achat désactivé dans l'aperçu privé », sans bouton, formulaire ni confirmation. Un test vérifie qu'aucun achat n'est présenté comme réussi.

**Administration (`apps/dashboard/src/extensions/publication/site*.tsx`).** Quatre entrées dans « Boutique et contenu » : Navigation, Blog, Médias de la boutique, Thème. Pour chacune : liste, création, écran d'édition avec réservation (réserver, renouveler, libérer), éditeur propre au type (champs par langue côte à côte ; une langue laissée vide est une traduction absente), bouton « Vérifier les liens et traductions », enregistrement en brouillon ou validé, historique des versions et comparaison avant/après, rendu privé dans un cadre (article en FR ou EN ; navigation, thème et média autour d'une page choisie). Les erreurs d'enregistrement s'affichent sous les boutons, avec les constats ; un conflit garde la saisie et propose de reprendre la dernière version.

## Jalon 2 — vérifications

| Commande | Résultat | Preuve |
|---|---|---|
| `npm run typecheck` (commerce, Dashboard, storefront) | réussi | `preuves/typecheck.txt` |
| `npm run build` (avec `ECOM_SESSION_FILE` de la session `v2-s21-b`) | réussi | `preuves/build.txt` |
| Build Dashboard composé S21 (`infra/tests/s21/vite.config.mts`) | réussi, écrans S21b présents dans le bundle | `preuves/dashboard-build-s21.txt` |
| `npm run test:storefront` (équivalent `node --test` dans `apps/storefront`) | **14/14** (9 du jalon 1, 5 nouveaux) | `preuves/storefront-tests.txt` |
| `node infra/tests/s21/verify.mjs` (`npm run test:s21`), API Vendure et PostgreSQL réels | **18/18** (12 du jalon 1, 6 nouveaux) | `preuves/verify.txt`, `preuves/integration.json` |
| `npm run test:s11` (non-régression) | **19/19** | `preuves/test-s11.txt` (résumé), `preuves/s11-integration.json` |
| `infra/tests/s21/browser-site.mjs`, Chromium isolé, ressources v2-s21-b, base neuve | **10 parcours, 48 captures**, débordement horizontal nul, aucune erreur de page, toutes les images chargées | `preuves/ui-s21b/browser.json`, `preuves/ui-s21b/*.png` |

Les six scénarios réels du jalon 2 couvrent :
1. Canal Belgique en `fr` et `en`, une page S11 dans chaque langue.
2. Média, article, navigation et réglages créés puis modifiés : deux versions chacun (brouillon puis validée), parents chaînés, schémas, empreintes distinctes ; traduction manquante consignée dans la version brouillon ; `UPDATE` et `DELETE` d'une version refusés par PostgreSQL ; documents de navigation et de thème sans titre, adresse ni texte alternatif recopiés, article sans prix ni stock ; journal des baux.
3. Rendu privé FR et EN de la page : liens `/fr/notre-table`, `/fr/blog/…`, `/fr/produits/…` puis `/en/our-table`, `/en/blog/…`, accent et typographie, logo servi par le serveur de médias (`image/png`), pied de page de la langue, versions rendues listées ; article FR et EN avec couverture, légende et prix du catalogue ; une nouvelle version de navigation apparaît au rendu suivant du même aperçu.
4. Deux éditeurs sur la même navigation : réservation refusée au second (`EDIT_RESERVED`) ; deux enregistrements simultanés avec la même révision : un seul aboutit, l'autre reçoit `TARGET_VERSION_CHANGED` ; le second éditeur, resté sur l'ancienne révision, est refusé à la réservation puis à l'enregistrement ; bail expiré et repris par le premier : l'ancien bail ne peut plus écrire (`EDIT_LEASE_LOST`). Une seule version ajoutée, celle du premier éditeur ; baux des deux comptes tracés.
5. Liens cassés et traductions : `checkSiteDocument` signale page absente, page d'une autre langue, produit supprimé, article absent (bloquants, avec chemin et langue) et libellé ou page EN manquants (non bloquants) ; enregistrement et création refusés `SITE_LINK_BROKEN` sans ligne écrite ; validation refusée `SITE_TRANSLATION_MISSING`, brouillon accepté avec ses constats ; lien non traduit absent du rendu EN avec avertissement ; produit supprimé après enregistrement : lien retiré du rendu et signalé ; logo et image absents `SITE_MEDIA_MISSING` ; adresse d'article en double `SITE_SLUG_TAKEN` ; couleur libre et langue hors canal refusées ; article sans anglais rendu en EN : `422` sans texte français.
6. Droits et isolement : lecteur sans `EditContent` refusé, autre canal `CONTENT_NOT_FOUND`, aucune requête de site dans la Shop API, adresses publiques en 404.

Le démarrage vérifie aussi qu'après les six migrations TypeORM n'a plus aucune requête de schéma à exécuter (`pendingSchemaQueries: []`) : la migration candidate décrit exactement les entités.

La recette graphique `browser-site.mjs` passe par l'administration Vite (5102) pour créer et modifier média, article, navigation et réglages, signaler la traduction anglaise manquante d'un article, refuser un lien cassé, afficher un conflit provoqué par un autre éditeur puis reprendre la dernière version, et préparer les rendus privés. Captures aux quatre dimensions 1440×900, 1024×768, 390×844 et 360×800 : écrans média, article (avec rendu), navigation, thème (avec rendu), liste du blog, storefront page FR, page EN, article FR et article EN. Captures d'état à 1440 et 390 : traduction manquante, lien cassé, conflit, listes. Trois défauts vus sur les captures ont été corrigés puis vérifiés : images (logo, couverture) cassées faute d'URL absolue, corrigé en exposant l'`Asset` à l'intercepteur du serveur de médias ; message d'échec d'enregistrement affiché hors de vue, déplacé sous les boutons ; captures d'état sans le message visible, cadrées sur lui.

## Jalon 2 — chemins

- `apps/commerce/src/plugins/publication/` : `site.entity.ts`, `site-document.ts`, `site.service.ts`, `migrations/1795982392540-SiteEntries.ts` (candidate) ; `publication.plugin.ts`, `publication.service.ts`, `preview-grant.ts` modifiés.
- `apps/dashboard/src/extensions/publication/` : `site.tsx`, `site-editors.tsx`, `site-types.ts` ; `index.tsx` (routes), `style.css` modifiés.
- `apps/storefront/` : `src/checkout.ts` ; types, vue, aperçu, API, thème (manifeste 1.1.0, rendu, CSS, libellés), tests modifiés.
- `infra/tests/s21/` : `verify.mjs` (6 cas), `browser-site.mjs`, `generate-migration.mjs`, contrôle de schéma dans `server.cjs` et `harness.mjs`, migration ajoutée dans `vendure-config.ts`.
- `docs/livraisons/S21/` : ce compte rendu, raccordements, preuves.

Contrats S02 : aucun changement. Migration : une candidate, trois tables. Dépendances : aucune.

## Jalon 2 — simulations et accès

- Aucune simulation dans les parcours : pages, produits, images, versions, baux, rôles et canaux sont réels. L'expiration d'un bail est forcée en SQL, comme dans S11 et le jalon 1. L'image de recette est un PNG généré localement.
- S20 n'est pas appelé : son plugin n'est pas dans la composition G1 utilisée par la recette. Les requêtes de `checkout.ts` ne sont pas validées contre le schéma S20.
- Playwright vient du cache npx local, hors dépôt (`PLAYWRIGHT_MODULE`).
- `node_modules` racine et Dashboard du worktree sont des liens symboliques vers le dépôt principal, non versionnés ; aucune installation.
- `npm run test:s11` réécrit la preuve suivie de S11 : elle a été restaurée (`git checkout HEAD -- docs/livraisons/S11/preuves/integration.json`) et la preuve de ce lot copiée dans `preuves/s11-integration.json`. `preuves/test-s11.txt` est le résumé des cas de ce rapport, pas la sortie brute.

## Jalon 2 — limites

- **Validation UI en attente** dans Responsively App : aucun créneau graphique attribué pour cette tâche autonome. Écrans à vérifier : `/dashboard/site/navigation`, `/dashboard/site/navigation/<id>` (réservation, liens, vérification, lien cassé, conflit, historique, rendu), `/dashboard/site/article` et `/dashboard/site/article/nouveau`, `/dashboard/site/article/<id>` (traduction manquante, rendus FR et EN), `/dashboard/site/media/nouveau` et `/dashboard/site/media/<id>`, `/dashboard/site/theme/<id>` ; storefront `/apercu/<id>` pour une page FR, une page EN, un article FR, un article EN, un article sans traduction. Dimensions : 1440×900, 1024×768, 390×844, 360×800. Les captures Chromium ne remplacent pas cette recette.
- Le rendu prend toujours la **dernière version** de la navigation, des réglages et des médias, brouillons compris : c'est un aperçu de travail. Choisir les versions publiées (sélection, artefact) relève du jalon 3. Il n'existe pas encore de sélection pour ces contenus.
- Une seule navigation (« principale ») et un seul jeu de réglages (« boutique ») sont rendus par canal ; d'autres identifiants sont conservés mais non affichés (l'écran le dit).
- Le contrôle des liens porte sur l'existence et la langue de la cible au moment de la vérification et de l'enregistrement. Une cible supprimée ensuite est signalée au rendu, pas dans l'historique.
- Les pages S11 ne peuvent pas être supprimées ; le cas « page supprimée » est donc couvert par une page absente du canal.
- La protection d'expérience S51 (`ContentProtection`) ne s'applique qu'aux pages S11 ; navigation, articles, médias et thème n'ont pas de point de protection (raccordement proposé).
- Sélecteur de produit par identifiant dans la navigation et les articles (pas de recherche) ; médias choisis parmi les 60 dernières images de la bibliothèque.
- Non testés : Safari, appareils réels, audit d'accessibilité complet, lecteur d'écran.

## Jalon 2 — ressources

`verify.mjs` : base jetable `.data/s21-test-*` sur ports libres, supprimée après exécution. `browser-site.mjs` : `.data/v2-s21-b/` avec API 4102, administration 5102, storefront 3102, PostgreSQL 5542, libres au démarrage ; services arrêtés et ports vérifiés libres à la fin (`portsFreed: true`). La base `v2-s21-b` est conservée, arrêtée, pour rejouer la recette. Aucun processus d'une autre session n'a été arrêté.

---

## Jalon 1 (livré précédemment, inchangé sauf mention)

Les fichiers du jalon 1 ont évolué avec le jalon 2 (autorisation d'aperçu avec `kind` et `languageCode`, thème 1.1.0, nombre de migrations attendu par `verify.mjs`) ; ses douze cas réels restent dans `verify.mjs` et passent. Les captures `preuves/ui/` datent du jalon 1 et n'ont pas été rejouées (`browser.mjs` inchangé).

### Réalisation

**Édition.** L'édition structurée reste celle de S11 : blocs texte, média et référence produit, versions immuables, baux et sélection. Le jalon n'ajoute pas de second éditeur. L'écran S21 relit les pages, versions et baux par les requêtes S11 et renvoie vers le dossier de page pour les modifier.

**API (`apps/commerce/src/plugins/publication/`).**
- `issueStorefrontPreview(pageId, version, expectedRevision)` (Admin API, droit `ReadContent`) contrôle la page dans le canal actif par `ContentService.detail`, refuse une révision dépassée (`TARGET_VERSION_CHANGED`) et signe une autorisation HMAC-SHA256 de dix minutes. Elle porte la page, la version, le canal, le compte et la révision, sans aucun contenu.
- **L'autorisation seule ne donne accès à rien** (correctif de revue, itération 2). Le storefront ne l'accepte qu'au terme d'un échange lié à la session d'administration de son auteur :
  1. `/apercu?grant=…` tire un nonce, le garde dans un cookie `HttpOnly` du navigateur et redirige vers l'API avec l'autorisation et le condensat SHA-256 du nonce ;
  2. `GET /storefront-preview/authorize` (route REST du plugin, sur l'origine de l'API) lit le cookie de session de l'administration, exige une session créée sur l'Admin API et appartenant au compte émetteur, puis renvoie au storefront un code HMAC (préfixe `sfb1`, distinct des autorisations `sfp1`) qui lie l'autorisation, l'identifiant de cette session et le condensat du nonce. Sans session : « Connexion requise » ; autre compte : « Aperçu d'un autre compte » ;
  3. le storefront vérifie le code avec le nonce de son cookie, puis garde autorisation, code et nonce dans le cookie d'aperçu.
- `storefrontPreview(grant, code, nonce)` (Shop API, appelée par le serveur du storefront) exige les trois. À chaque rendu, l'API vérifie les deux signatures, que le nonce correspond au condensat, que la session d'administration liée existe toujours, n'est ni expirée ni invalidée et appartient à l'émetteur (une déconnexion coupe donc l'aperçu), puis le serveur recharge le compte émetteur avec ses rôles, recrée son contexte dans le canal et refait le contrôle `ReadContent` de S11. Un rôle retiré coupe l'accès au rendu suivant. Si la révision a changé, la réponse ne contient aucun contenu (`state: stale`). Elle donne l'état du bail selon l'horloge PostgreSQL, et l'existence de chaque référence produit ou média dans le canal.
- Aucun prix ni stock ne transite par ce module.

**Storefront (`apps/storefront/`).** Serveur Node 24 sans dépendance. Il mène l'échange ci-dessus, garde le résultat dans un cookie `HttpOnly`, `SameSite=Lax`, limité à `/apercu/<id>`, et retire autorisation et code de l'adresse par des redirections. À chaque affichage, il relit l'aperçu, puis les produits par la Shop API du canal de la page (`priceWithTax`, `currencyCode`, `stockLevel`). Les réponses sont privées (`no-store`, `noindex`), sans script, et toute autre adresse répond 404 : aucun brouillon n'est public. Le détail des routes est dans le [README](../../../apps/storefront/README.md).

**Thème.** `boutique@1.0.0`, identité `boutique@1.0.0+sha256:<16 hex>` calculée sur les fichiers de rendu listés dans le manifeste et exposée par `/health`, l'en-tête `X-Theme-Version` et le pied de l'aperçu. Le thème déclare les schémas de contenu qu'il sait rendre (`local-preview-1`) et refuse les autres. Texte échappé, formats monétaires par langue et devise, états de stock, produit retiré, produit non vendable, média absent.

**Administration (`apps/dashboard/src/extensions/publication/`).** Entrée « Rendu boutique » dans la section « Boutique et contenu » : liste des pages du canal, puis écran de rendu avec choix de version, état (brouillon, validée, sélectionnée), état du bail, empreinte du contenu, mention « non publiée », bouton de préparation, cadre du rendu (largeur du panneau ou 390 px) et lien vers un nouvel onglet. Conflit de révision affiché avant tout rendu, avec rechargement explicite. Couleurs, espacements, rayons, contrôles de 44 px et focus suivent la direction S01, limités à `.sfp`.

**États lisibles, sans rendu trompeur.**

| Situation | Résultat |
|---|---|
| Page modifiée après la préparation | Storefront `409` « La page a changé », aucun contenu ; préparation sur ancienne révision refusée (`TARGET_VERSION_CHANGED`) |
| Bail expiré | Rendu exact de la version, avertissement explicite ; l'écriture reste refusée par S11 (`EDIT_LEASE_LOST`) |
| Produit supprimé ou absent du canal | Bloc remplacé par « Ce produit a été retiré du catalogue », aucun prix, avertissement « ne pourra pas être publiée en l'état » |
| Produit désactivé | « Non disponible à la vente sur ce marché », distinct de la suppression |
| Schéma de contenu inconnu du thème | `422` « Thème incompatible », aucun rendu approximatif |
| API injoignable | `503` « Catalogue injoignable », aucun prix |
| URL complète du lien ouverte sans session d'administration | `401` « Connexion requise », aucun contenu, aucun cookie d'aperçu posé |
| Lien ouvert par un autre compte connecté | `403` « Aperçu d'un autre compte », aucun contenu |
| Adresse de retour (code) rejouée sans le nonce, ou avec le nonce d'un autre navigateur | `401`, aucun contenu |
| Déconnexion du marchand, cookie d'aperçu conservé | `401` « Session terminée » au rendu suivant |
| Anonyme sans cookie, lien falsifié, autre secret, expiré, droits retirés | `401`, `403`, `403`, `410`, `403` sans contenu |

### Vérifications

| Commande | Résultat | Preuve |
|---|---|---|
| `npm run typecheck` (commerce + Dashboard, extension incluse) | réussi | `preuves/typecheck.txt` |
| `tsc -p apps/storefront/tsconfig.json` et `node --test` storefront | réussi, **9/9** (dont l'étape 1 de l'échange : nonce gardé, défi seul transmis, refus sans liaison) | `preuves/storefront-tests.txt` |
| `npx tsc -p infra/tests/s21/tsconfig.json` | réussi | — |
| `npm run build` (avec `ECOM_SESSION_FILE` d'une session de recette ; le défaut `.data/v0-s00-a` est absent du worktree) | réussi | `preuves/build.txt` |
| Build Dashboard composé S21 (`infra/tests/s21/vite.config.mts`) | réussi, extension présente dans le bundle | `preuves/dashboard-build-s21.txt` |
| `node infra/tests/s21/verify.mjs`, API Vendure et PostgreSQL réels | **12/12** | `preuves/integration.json`, `preuves/verify.txt` |
| `npm run test:s11` (non-régression) | **19/19** | `preuves/test-s11.txt`, `preuves/s11-integration.json` |
| `infra/tests/s21/browser.mjs`, Chromium isolé, ressources v2-s21-b | **17 parcours, 28 captures**, débordement horizontal mesuré nul, aucune erreur de page | `preuves/ui/browser.json`, `preuves/ui/*.png` |

Les douze scénarios réels couvrent : démarrage sur la composition G1 avec cinq migrations inchangées ; identité de thème stable après redémarrage ; page Belgique avec produit importé par S10 rendue à 12,90 € et « En stock », valeurs identiques à la Shop API, sans prix ni stock dans le document stocké ; page États-Unis à 15,90 $ en anglais ; prix passé à 14,90 € et stock à 0, rendu suivant à jour sans nouvelle version ni changement d'empreinte ; refus anonymes et falsifications (adresse publique, cookie d'un autre aperçu, charge modifiée, autre secret, expiration, Admin API sans session, code d'erreur inconnu non repris) ; **URL complète du lien ouverte par un client sans session : `303 → 303 → 401`, refus `PREVIEW_LOGIN_REQUIRED` de l'API, aucun contenu à aucune étape, aucun cookie d'aperçu** ; adresse de retour rejouée sans nonce et avec le nonce d'un autre navigateur, appel serveur avec un mauvais nonce, code correctement signé désignant une session inexistante (`PREVIEW_SESSION_ENDED`), puis cas positif avec le bon nonce ; droits relus à chaque rendu (rôle retiré, page d'un autre canal, lecteur sans `ReadContent`), lien d'un membre ouvert par l'administrateur et inversement (`403`), déconnexion du membre puis rendu refusé avec le cookie conservé (`401`) ; conflit de version ; bail expiré ; référence supprimée et produit désactivé ; API injoignable.

La recette graphique a capturé, aux quatre dimensions 1440×900, 1024×768, 390×844 et 360×800 : liste des pages, écran de rendu avec le cadre, storefront Belgique et États-Unis. Elle a aussi capturé le conflit dans l'administration (1440, 390), la référence supprimée (1440, 360), le bail expiré et l'aperçu périmé (1440, 390), l'accès anonyme (390 : URL complète du lien ouverte dans un navigateur sans session, « Connexion requise ») et le cadre en largeur mobile. Le cadre de l'administration passe par l'échange complet (storefront 3102 → API 4102 → storefront) avec la session ouverte dans l'administration Vite 5102, et les captures storefront directes se font dans un contexte connecté à l'Admin API. Deux défauts vus sur les captures ont été corrigés puis vérifiés : sélecteur de version vide avant ouverture (libellés fournis à Base UI) et message de conflit placé sous la ligne de flottaison (déplacé au-dessus du bouton).

Observation : le stock d'un marché dépend des emplacements de son canal. Dans la recette graphique, la carafe est « En stock » en Belgique (stock à l'entrepôt belge) et « Out of stock » aux États-Unis (aucun stock à l'entrepôt américain). C'est la valeur de la Shop API, pas un défaut du rendu.

### Chemins

- `apps/commerce/src/plugins/publication/` : `preview-grant.ts`, `publication.service.ts`, `publication.plugin.ts`.
- `apps/dashboard/src/extensions/publication/` : `index.tsx`, `style.css`.
- `apps/storefront/` : `package.json`, `tsconfig.json`, `README.md`, `src/` (serveur, client API, vue, aperçu, thème), `test/`.
- `infra/tests/s21/` : configuration composée, serveur, harnais, `verify.mjs`, `browser.mjs`, configuration Vite, README.
- `docs/livraisons/S21/` : ce compte rendu, raccordements, preuves.

Contrats : aucun changement. Migrations : aucune. Nouvelles dépendances : aucune.

### Simulations et accès

- Aucune simulation dans le parcours : produits, prix, stocks, pages, versions, baux, rôles et canaux sont réels. L'expiration du bail est forcée en SQL, comme dans S11/G1.
- Secret d'aperçu dérivé du secret de cookie de session (recette) ; source définitive à choisir par l'intégrateur.
- Playwright vient du cache npx local, hors dépôt (`PLAYWRIGHT_MODULE`).
- `node_modules` racine et Dashboard du worktree sont des liens symboliques vers le dépôt principal, créés pour exécuter les contrôles sans installation. Ils ne sont pas versionnés.
- `npm run test:s11` réécrit `docs/livraisons/S11/preuves/integration.json` (fichier suivi de S11). Après chaque exécution, ce fichier est restauré à son état versionné (`git checkout HEAD -- docs/livraisons/S11/preuves/integration.json`) ; la preuve de non-régression propre à ce lot est copiée dans `preuves/s11-integration.json`. Raccordement proposé : rendre le chemin de sortie de S11 paramétrable.

### Limites

- **Validation UI en attente** dans Responsively App : aucun créneau graphique attribué ni accès au contrôle de l'ordinateur pour cette tâche autonome. Écrans à vérifier : `/dashboard/storefront` (liste), `/dashboard/storefront/<id>` (choix de version, préparation, cadre, bouton « Mobile 390 px », conflit et rechargement), storefront `/apercu/<id>` (page Belgique, page États-Unis, référence retirée, bail expiré, aperçu périmé, accès anonyme). Dimensions : 1440×900, 1024×768, 390×844, 360×800. Les captures Chromium ne remplacent pas cette recette.
- Storefront sans Next.js (non installé ; décision de dépendance à l'intégrateur).
- Garantie obtenue : un aperçu ne s'affiche que dans le navigateur qui a mené l'échange avec la session d'administration de son auteur, tant que cette session existe, que le compte garde `ReadContent` dans le canal et au plus dix minutes. L'autorisation et le code restent sans état côté serveur (pas de révocation individuelle avant expiration autrement que par déconnexion ou retrait de droits). Quiconque détient le cookie d'aperçu du navigateur du marchand (accès à son poste ou à son profil) voit l'aperçu, comme il verrait l'administration.
- La garantie repose sur le cookie de session de l'administration (`tokenMethod` avec `cookie`) envoyé lors de la navigation vers l'API : administration, API et storefront doivent rester sur le même site en déploiement (voir raccordements). Un compte connecté uniquement par jeton porteur, sans cookie, ne peut pas ouvrir d'aperçu.
- La session d'administration est relue en base à chaque rendu (une requête de plus par affichage).
- Non testés de bout en bout : bloc média (couvert par le code et la recette S11 pour l'aperçu admin), refus `PREVIEW_UNAVAILABLE` sans secret (relu, non exécuté), schéma de thème incompatible (test unitaire seulement, une version stockée ne peut pas être modifiée). Safari, appareils physiques et audit d'accessibilité complet non couverts.
- Hors périmètre de ce jalon : publication et artefact, cache partitionné, navigation, blog, traductions liées, édition conversationnelle et code isolé (jalons 2 à 6). Checkout et mesure non modifiés.

### Ressources

`verify.mjs` utilise des ports libres et une base jetable sous `.data/s21-test-*` ; services arrêtés en fin de test. `browser.mjs` utilise `.data/v2-s21-b/` avec API 4102, administration 5102, storefront 3102 et PostgreSQL 5542, libres au démarrage ; tous ses services sont arrêtés et les ports vérifiés libres à la fin (`portsFreed: true`). Aucun processus d'une autre session n'a été arrêté. La base `.data/v2-s21-b/` est conservée, arrêtée, pour rejouer la recette.
