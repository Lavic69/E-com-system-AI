# S21 jalon 6 — modèle de menace et choix d'isolation du code de thème

Statut : **Jalon 6 non clos : bac à sable applicatif éprouvé, code libre désactivé, en attente d'une frontière système éprouvée (worker dédié sans secrets ni accès base, confinement réseau, limites mémoire du système).**

Aucune installation ne peut activer l'exécution de code libre : il n'existe ni réglage, ni option du plugin, ni variable d'environnement, ni appel d'API pour cela. Le bac à sable décrit ici n'est exercé que par la recette (`infra/tests/s21/`). Il ne doit pas être présenté comme une garantie suffisante contre du code non fiable ([ARCHITECTURE.md](../../produit/ARCHITECTURE.md), section 8).

## 1. Ce qui est protégé, et contre qui

Le code de thème est écrit par un marchand, par un membre de son équipe ou par un agent. Il est traité comme hostile : il peut être erroné, compromis ou rédigé pour nuire.

| Bien à protéger | Menace |
|---|---|
| Secrets de l'installation (variables d'environnement, fichiers de session, clés) | lecture puis sortie par le résultat, le journal ou le réseau |
| Bases PostgreSQL | connexion directe depuis le code proposé |
| Fichiers du serveur et des autres propositions | lecture ou écriture hors de l'espace de la proposition |
| Réseau interne et externe | appel d'un service local, exfiltration, téléchargement de code |
| Disponibilité du serveur | boucle sans fin, mémoire ou disque saturés, processus lancés |
| Visiteurs de la boutique publiée | script, ressource externe ou balise active dans le rendu |
| Circuit de publication | code publié sans construction, sans aperçu ou sans approbation de ce contenu exact |

## 2. Principe

1. **Le code proposé ne s'exécute qu'à la construction**, jamais dans le serveur commerce ni dans le storefront. La boutique publiée n'exécute aucun code du marchand.
2. **La construction ne reçoit que des données de démonstration** fixes. Aucune donnée de la boutique n'entre dans le bac à sable.
3. **La sortie est une donnée inerte** : une feuille de style et un arbre de mise en page. Elle est validée par le serveur avant d'être enregistrée, puis de nouveau par le storefront avant tout rendu. Tout le reste est refusé.
4. **La sortie suit le circuit existant** : version immuable, construction identifiée par empreinte, aperçu privé, approbation liée aux deux empreintes (source et sortie), artefact S21c, publication, retour arrière.

## 3. Environnement d'exécution (éprouvé en recette seulement)

Un processus Deno jetable par construction, lancé par `sandbox.ts` (module sans dépendance Vendure) :

| Ressource | Autorisé | Refusé |
|---|---|---|
| Lecture de fichiers | le dossier source de la proposition, le dossier du superviseur | tout autre chemin. **Deno suit un lien symbolique présent dans un dossier lisible** (constaté par les tests) : l'hôte écrit lui-même les sources, refuse d'exécuter un dossier source qui contient autre chose que des fichiers ordinaires, et le bac à sable ne peut ni écrire dans ce dossier ni créer de lien |
| Écriture de fichiers | le dossier de sortie de cette construction | tout autre chemin |
| Variables d'environnement | aucune : le processus démarre avec un environnement vide (`DENO_DIR`, `NO_COLOR`, `DENO_NO_UPDATE_CHECK` seulement) et sans permission de lecture | toutes |
| Réseau | aucun | toute adresse, locale ou distante, DNS compris |
| Import de code | fichiers `.js` du dossier source | `http(s):`, `npm:`, `jsr:` (`--no-remote`, `--no-npm`, aucune permission d'import), import dynamique hors du dossier |
| Sous-processus, FFI, informations système | aucun | tous |
| Durée | 5 s par défaut | arrêt par le superviseur, puis `SIGKILL` du groupe de processus par l'hôte 2 s plus tard |
| Mémoire | 256 Mo de mémoire résidente pour le processus | arrêt par le superviseur (mesure toutes les 10 ms) ; tas V8 plafonné à la même valeur en second rempart |
| Taille des sources | 32 fichiers, 256 Ko au total | refus avant exécution |
| Taille de la sortie | dossier de sortie 1 Mo et 16 fichiers ; résultat 128 Ko ; CSS 64 Ko ; 400 nœuds | arrêt par l'hôte (mesure toutes les 100 ms) ou refus à la validation |
| Journal | 16 Ko conservés, le reste ignoré | — |

Le code proposé s'exécute dans un *worker* du processus. Le fil principal (superviseur, code de l'hôte) mesure la mémoire et le temps ; le worker ne peut pas l'atteindre. Le worker garde les permissions du processus : il peut écrire dans le dossier de sortie. Ce dossier est donc lu par l'hôte comme une entrée hostile (fichier ordinaire exigé, liens refusés, taille bornée, validation stricte).

**Capacité bornée.** Une seule construction s'exécute à la fois. Deux au plus attendent derrière elle, et un canal n'occupe qu'une place (en cours ou en attente). Toute demande au-delà est refusée aussitôt (`busy`, `THEME_CODE_BUSY` par l'API), sans être mise en file ni conservée. Avec la limite de 5 s et l'arrêt forcé 2 s plus tard, le constructeur ne peut pas être immobilisé plus de 3 × 7 s par les demandes déjà admises, quel que soit le nombre de demandes reçues.

## 4. Sortie inerte

```json
{ "schema": "theme-bundle-1", "css": "…", "layout": [ … ] }
```

- `layout` : arbre de nœuds. Un nœud est un texte, un emplacement `{ "slot": "header" | "content" | "footer" }` ou un élément `{ "tag", "class", "children" }`. Balises permises : `div`, `section`, `header`, `footer`, `aside`, `p`, `span`, `strong`, `em`, `h2`, `h3`, `ul`, `li`. Seul attribut : `class` (mots simples). Aucun lien, image, script, style en ligne ni attribut d'événement n'est exprimable. `content` figure exactement une fois ; `header` et `footer` au plus une fois.
- `css` : texte. Refusés : `@import`, `url(`, la barre oblique inverse (échappements CSS), `<`, `expression(`, `image-set(`. La politique de sécurité du storefront (`default-src 'none'; style-src 'self'; img-src <API>`) interdit de toute façon les ressources externes ; le refus à la validation est un second rempart.
- Les textes sont échappés par le storefront. Les emplacements sont remplis par le rendu du thème intégré : prix, stock, liens et images ne passent jamais par le code proposé.

## 5. Décision à confirmer : Deno

**Pourquoi.** Deno refuse par défaut fichiers, réseau, environnement et sous-processus, et traite un contournement de ses permissions comme une faille de sécurité. C'est un binaire unique, déjà présent sur la machine de recette.

**Alternatives écartées.**

| Alternative | Raison |
|---|---|
| Node 24 `--permission` | ne restreint pas le réseau dans cette version ; sa documentation précise que ce n'est pas une frontière contre du code malveillant |
| `node:vm` | n'est pas une frontière de sécurité |
| Docker ou autre conteneur | absent de la machine ; un conteneur seul ne suffit pas selon l'architecture |
| `sandbox-exec` (macOS) | propre à macOS, déprécié, et refusé depuis une mission (« sandbox_apply: Operation not permitted ») : impossible à éprouver ici |
| `isolated-vm`, QuickJS WebAssembly | nouvelles dépendances npm, non installables dans ce lot |
| Service d'exécution hébergé | service payant et envoi externe, hors autorisation |

**Version épinglée.** `2.9.5`, celle des tests. Un constructeur fondé sur ce bac à sable lit `deno --version` et refuse (`THEME_CODE_DISABLED`) si le binaire est absent ou d'une autre version. Il exécute ensuite une sonde : un code témoin tente de lire une variable, de lire et d'écrire hors de son espace, de joindre un port local ouvert pour l'occasion et de lancer un processus. Si une seule tentative aboutit, le constructeur reste fermé.

**Ce que la décision engage aujourd'hui.** Rien dans une installation : Deno n'est requis que sur la machine qui lance la recette. La question posée à Victor est de savoir si Deno doit rester la couche applicative du futur worker de construction.

Deno n'est pas une dépendance npm : aucun manifeste ni verrouillage n'est modifié.

## 6. Dans l'application : code libre désactivé

- **Propositions** : créer une proposition et enregistrer une version restent possibles. Ce sont des textes versionnés, immuables et consultables ; ils ne sont jamais exécutés.
- **Construction, aperçu, approbation** : refus `THEME_CODE_DISABLED`, message « Isolation système non éprouvée : le code libre est désactivé… ».
- **Publication** : sans approbation possible, aucun code libre n'entre dans un artefact. Si une approbation existe malgré tout dans la base (données écrites par une recette), construire ou publier un artefact est refusé avec le même message, qui demande de retirer l'approbation. Le retrait reste toujours permis, et l'écran Publication reste lisible.
- **Aucun interrupteur.** Le seul point par lequel une construction peut s'exécuter est le champ statique `ThemeCodeService.builder`, que l'application n'affecte jamais et qu'aucune option, aucun réglage ni aucune API n'atteint. C'est le point de raccordement du futur constructeur placé derrière une frontière système éprouvée.
- **Recette.** `infra/tests/s21/vendure-config.ts`, code de test absent d'une installation, y branche le bac à sable Deno seul quand la recette nomme le binaire (`S21_THEME_CODE_DENO`). Cela sert à éprouver le circuit ; ce n'est pas une frontière système.

### Ce qui manque pour clore le jalon

Une seconde frontière, construite et éprouvée par des tests d'évasion qui réussissent même si les permissions de Deno sont retirées :

1. un worker de construction dédié, sur un compte ou une machine sans secrets ni accès aux bases ;
2. un confinement réseau imposé par le système (espace réseau vide ou équivalent) ;
3. des limites mémoire, processeur et disque imposées par le système (cgroup, micro-VM) ;
4. la même batterie de tentatives rejouée sur la plateforme de déploiement (Linux).

Depuis une mission, rien de cela n'a pu être construit : `sandbox-exec` y est refusé (« sandbox_apply: Operation not permitted », revérifié le 29 novembre 2026), Docker et tout autre moteur de conteneur sont absents.

## 7. Limites connues

- **Une seule couche, donc code libre désactivé.** Le bac à sable repose sur les permissions de Deno. Une faille de Deno ou de V8 donnerait au code proposé les droits du compte qui lance la construction. La seconde couche n'a pu être ni construite ni testée depuis une mission : c'est ce qui laisse le jalon ouvert.
- **En recette, la construction est lancée par le serveur commerce de test**, sur la même machine. L'architecture prévoit un worker dans un environnement jetable sans secrets ; `sandbox.ts` n'a aucune dépendance Vendure pour pouvoir y être déplacé.
- **Un point de raccordement en code subsiste** (`ThemeCodeService.builder`). Un développeur qui modifie la composition du serveur peut y brancher un constructeur, comme il peut écrire n'importe quel plugin : la revue de l'intégration doit refuser tout branchement qui n'apporte pas la frontière système éprouvée.
- **Un artefact déjà publié avec du code** (recette) reste servi et reste une cible de retour arrière : c'est une donnée inerte validée, aucun code n'est exécuté pour le servir.
- **Liens symboliques.** Deno contrôle le chemin demandé, pas sa cible : un lien placé dans le dossier source donnerait accès à sa cible. La parade est côté hôte (contrôle du dossier avant exécution, aucune écriture permise dans ce dossier). Un processus tiers capable d'écrire dans le dossier de travail entre ce contrôle et le lancement contournerait la parade : le dossier de travail doit rester privé (créé en mode 0700).
- **Mémoire.** La limite est mesurée toutes les 10 ms : une allocation très rapide peut la dépasser de quelques centaines de Mo avant l'arrêt. Seul un cgroup donne une limite dure.
- **Disque.** Même réserve pour le dossier de sortie (mesure toutes les 100 ms). Le cache interne de Deno (`DENO_DIR`) est placé dans l'espace jetable.
- **Processeur.** Le code peut occuper tous les cœurs pendant la durée permise.
- **Canaux cachés** (temps, charge) non traités. Le bac à sable ne contient aucune donnée de la boutique, ce qui en limite l'intérêt.
- **Le CSS approuvé peut masquer ou déplacer du contenu** de la boutique du marchand. C'est le rôle de l'aperçu et de l'approbation humaine.
- **Plateforme.** Éprouvé sur macOS arm64 avec Deno 2.9.5. Linux non éprouvé.
