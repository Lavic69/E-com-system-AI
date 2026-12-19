# Qu'est-ce qui rend une ligne de commande pilotable par un agent ?

Recherche du 19 décembre 2026 pour le ticket [#35](https://github.com/Lavic69/E-com-system-AI/issues/35) de la carte [#31](https://github.com/Lavic69/E-com-system-AI/issues/31). Elle rassemble des faits sur les agents (Claude Code, Codex), sur le protocole MCP et sur cinq lignes de commande comparables. Elle ne choisit rien et ne dessine pas la ligne de commande de la plateforme.

## Réponse courte

Un agent pilote une ligne de commande comme le ferait un script : il lance une commande, lit ce qu'elle écrit, regarde si elle a réussi, puis décide de la suite. Personne n'est là pour répondre à une question posée en cours de route, et ce que la commande écrit est tronqué au-delà d'une certaine longueur. Les éditeurs des agents et les outils étudiés se rejoignent sur sept points.

1. **Une ligne de commande suffit à un agent.** Anthropic écrit que, pour un système qui a une ligne de commande, c'est « usually the easiest way in », et réserve MCP aux systèmes qui n'en ont pas. Claude Code et Codex savent tous deux lancer des commandes, se brancher à un serveur MCP, lire un fichier `AGENTS.md` et charger des skills au même format ouvert.
2. **Les outils comparables livrent pourtant les trois ensemble.** Stripe, Shopify et WordPress Studio distribuent chacun un « plugin » pour Claude Code et pour Codex, qui installe d'un coup l'accès à l'outil et des skills. La répartition diffère : Shopify fait passer la gestion de la boutique par sa ligne de commande, Stripe par un serveur MCP qu'il héberge, Studio par un serveur MCP local que sa ligne de commande démarre.
3. **La forme qui compte tient en peu de choses.** Une sortie JSON demandée par une option, dont le format ne change qu'avec une version majeure ; le résultat d'un côté, les messages de progression de l'autre ; un code de sortie qui dit succès ou échec ; des erreurs qui disent quoi faire ; une option qui coupe toute question ; un essai à blanc ; une aide et une liste des commandes lisibles par une machine.
4. **Chez les outils les plus récents, écrire demande un geste de plus.** Shopify refuse toute modification d'une boutique sans l'option `--allow-mutations`. Stripe travaille par défaut dans un environnement d'essai et demande `--live` pour les vraies données. Studio met les fichiers à la Corbeille et enregistre un point de restauration avant que son agent ne change un site.
5. **L'agent ne voit jamais le secret.** La connexion se fait dans le navigateur du marchand ; chez `gh` et Stripe, le jeton va ensuite dans le trousseau du système. Studio l'écrit dans les consignes de son serveur : l'agent ne lance pas la connexion et ne demande pas de jeton dans la conversation. Stripe a prévu une connexion en deux temps pour les agents, où la commande rend l'adresse à ouvrir puis attend l'accord.
6. **L'approbation existe à deux étages.** Le premier est celui de l'agent : Claude Code et Codex demandent avant de lancer une commande, selon des règles qui reconnaissent le début de la commande. Le second est celui du service. Stripe retient chez lui une action sensible lancée avec une clé marquée « agent » jusqu'à l'accord d'une personne désignée. Studio pose sa propre question avant une suppression ou un remplacement, en plus de celle de l'agent.
7. **Le projet a déjà le second étage.** Action proposée, approbation liée au contenu exact de la proposition, clé d'effet qui empêche le double effet, résultat incertain, journal et dossier d'action existent côté serveur et sont testés. Ce qui n'existe pas : la ligne de commande, et un endroit hors du Dashboard où le marchand approuve.

Aucun essai n'a été fait avec un agent réel. Les points marqués [à essayer] sont des déductions.

## Méthode et niveaux de preuve

- **Documentation des agents**, lue le 19 décembre 2026 dans ses versions Markdown : Claude Code (`code.claude.com/docs`) et Codex (`developers.openai.com/codex`, qui redirige ce jour vers `learn.chatgpt.com/docs`).
- **Spécification MCP**, révision `2026-07-28`, la plus récente publiée sur `modelcontextprotocol.io` ce jour (les révisions précédentes sont `2025-11-25`, `2025-06-18`, `2025-03-26` et `2024-11-05`).
- **Outils comparables** : documentation officielle et dépôts publics, lus le même jour. Les dépôts sont cités avec leur branche par défaut ; `Automattic/studio` a été lu au commit `b81ecec089` du 18 décembre 2026.
- **Aide intégrée lue sur le poste** : `gh` 2.92.0 (28 avril 2026) et la ligne de commande de WordPress Studio 2.4.0. Seules des commandes d'aide et de version ont été lancées. Stripe CLI, Shopify CLI et `wp-cli` ne sont pas installés : ils sont décrits d'après leur documentation seulement. La documentation en ligne de Studio décrit la version 2.7.0, plus récente que la 2.4.0 installée.
- **Code du projet**, lu sur `main` au commit `f9de0f9` : `apps/commerce/src/plugins/operations/`, `packages/contracts/`, `docs/livraisons/S12/`. Le ticket nomme `packages/operations` ; ce dossier n'existe pas, le module vit dans `apps/commerce/src/plugins/operations/`. `@vendure/core` 3.8.0 a été lu dans `node_modules`.
- **Vocabulaire** : celui de `docs/produit/GLOSSARY.md`. Le terme « Ligne de commande » est annoncé par la carte #31 mais n'est pas encore dans le glossaire de `main`.
- Rien n'a été installé, aucun compte créé, aucun agent lancé contre ces outils.

**Un effet de bord constaté pendant la lecture.** `studio --version` a déplacé les réglages de Studio vers `~/.studio/config.json` à son premier lancement, en gardant les anciens dans `~/.studio/legacy-config`. Une commande de version ou d'aide n'est donc pas toujours sans effet, alors qu'un agent les lance sans demander.

| Marque | Sens |
|---|---|
| **[doc]** | Documentation officielle de l'éditeur, ou spécification MCP |
| **[code]** | Lu dans le code d'un dépôt public, dans l'aide intégrée d'un outil installé, ou dans le code du projet |
| **[amont]** | Dépôt, README ou fichier de skill publié par l'éditeur de l'outil |
| **[à essayer]** | Déduit de la lecture, à confirmer par un essai avant de s'y fier |

## 1. Les conventions qui comptent pour un agent

### Ce que l'agent impose à toute commande

- **[doc]** Claude Code lance les commandes dans un shell non interactif. Chaque commande a un délai : deux minutes par défaut, dix au plus. Au-delà de 30 000 caractères environ, la sortie est rangée dans un fichier et l'agent n'en reçoit qu'un aperçu de 2 000 caractères. Les commandes longues passent en tâche de fond ([Tools reference](https://code.claude.com/docs/en/tools-reference)).
- **[doc]** Claude Code pose `CLAUDECODE=1` dans l'environnement des commandes qu'il lance. Un outil peut donc savoir qu'un agent le conduit ([Recommend your plugin from your CLI](https://code.claude.com/docs/en/plugins/cli-hints)).
- **[doc]** Codex exécute les commandes dans un bac à sable du système. Par défaut : écriture limitée au dossier de travail et réseau coupé. Quand le réseau est ouvert à travers son proxy, les adresses locales et privées restent bloquées sauf exception déclarée (`allow_local_binding`). `codex exec`, son mode sans interaction, tourne par défaut en lecture seule ([Agent approvals & security](https://learn.chatgpt.com/docs/agent-approvals-security), [Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode)).
- **[doc]** Les deux agents autorisent les commandes par leur début. Claude Code écrit `Bash(git commit *)` ; Codex écrit `prefix_rule(pattern = ["gh", "pr", "view"])` et précise que `gh pr --repo openai/codex view 7888` ne correspond pas, parce que le motif doit être un préfixe exact ([Configure permissions](https://code.claude.com/docs/en/permissions), [Rules](https://learn.chatgpt.com/docs/agent-configuration/rules)).
- **[à essayer]** Conséquence : une commande dont le nom dit ce qu'elle fait (`outil produits lister`, `outil produits modifier`) se laisse autoriser finement, lecture d'un côté, écriture de l'autre. Une option globale placée avant la sous-commande casse la règle.
- **[à essayer]** Une ligne de commande qui parle à une boutique, en atelier sur `localhost` ou en ligne, a besoin du réseau : dans le bac à sable par défaut de Codex, elle demandera une autorisation ou un réglage.

### Les huit conventions du ticket

| Convention | Ce que disent les sources | Qui le fait |
|---|---|---|
| **Sorties structurées** | **[doc]** Shopify CLI 5.0 : « Finite commands […] write that result to stdout. Parse stdout as one JSON document. Progress and diagnostics use JSON events on stderr. » Les commandes continues émettent du JSON Lines. « JSON contracts follow the CLI version. A breaking result change requires a major CLI version. » **[doc]** Anthropic conseille d'offrir une réponse courte et une réponse détaillée, de paginer, de filtrer, de tronquer, et de rendre des noms lisibles plutôt que des identifiants opaques. | `gh --json <champs>` avec `--jq` intégré ; Shopify `--json` et `--json-schema` ; `wp --format=json\|csv\|ids\|count\|yaml` et `--fields` ; `studio --format json` ; Stripe rend le JSON de son API |
| **Codes de sortie** | **[code]** `gh` : 0 réussite, 1 échec, 2 annulation, 4 authentification requise. **[doc]** Shopify : zéro pour une réussite, une absence de changement ou une confirmation refusée ; non nul pour une validation en échec, un travail partiel ou une erreur fatale, et « a nonzero exit can still include useful validation or partial-result data ». **[doc]** `wp` : `WP_CLI::error()` écrit sur la sortie d'erreur et sort avec le code 1. | `gh`, Shopify, `wp` |
| **Erreurs exploitables** | **[doc]** MCP sépare l'erreur de protocole de l'erreur d'exécution, rendue avec `isError: true` : elle contient « actionable feedback that language models can use to self-correct and retry ». **[doc]** Shopify rend un document d'erreur unique, `{"error": {"type": "abort", "message": "…"}}`, avec trois types (`abort`, `bug`, `external`), des détails et un `code` stable quand il existe. **[code]** Le serveur MCP de Studio rend à l'agent une phrase qui dit quoi faire : « Not approved: the user declined, so nothing was changed. Do not reach the same result another way. » | MCP, Shopify, Studio |
| **Mode sans interaction** | **[doc]** Shopify : `--no-input` coupe les questions et l'ouverture du navigateur ; chaque option a une variable d'environnement (`SHOPIFY_FLAG_STORE`, etc.). **[code]** `gh` : `GH_PROMPT_DISABLED`. **[doc]** Stripe : `stripe login --non-interactive` « activates automatically when standard input isn't a terminal ». **[doc]** `wp` : `--prompt` ne demande les arguments que si on l'ajoute ; les confirmations se lèvent par `--yes`. | Shopify, `gh`, Stripe, `wp` |
| **Essai à blanc** | **[code]** `studio delete --dry-run` montre ce qui serait supprimé ; **[doc]** `studio push --dry-run` nomme le site qui serait remplacé. **[doc]** `wp search-replace --dry-run` fait tout le travail sans enregistrer. **[code]** `gh pr create --dry-run`, avec l'avertissement « May still push git changes ». **[doc]** `stripe agent setup --json` : « Print machine-readable status and planned actions without making changes. » **[amont]** `wp ability validate` vérifie une entrée sans exécuter. | Studio, `wp`, `gh`, Stripe |
| **Confirmation des actions destructrices** | **[doc]** `wp` : `WP_CLI::confirm()` pose la question, `--yes` y répond. **[doc]** `gh repo delete --yes`, et la suppression exige en plus une portée `delete_repo` absente par défaut. **[doc]** Shopify : `--force` sur `theme publish`, `theme delete`, `theme duplicate`. **[doc]** Stripe : `-c, --confirm` saute l'avertissement. | Tous |
| **Opérations rejouables sans double effet** | **[doc]** Stripe : `-i, --idempotency <key>` empêche le rejeu pendant 24 heures ; l'API compare les paramètres à ceux de la première requête et rend une erreur s'ils diffèrent. **[doc]** MCP : `idempotentHint`, « calling the tool repeatedly with the same arguments will have no additional effect ». **[doc]** Claude Code ne rejoue un appel MCP interrompu que si l'outil porte `idempotentHint` ou `readOnlyHint`. **[code]** `gh pr merge --match-head-commit SHA` ne fusionne que si la tête n'a pas bougé. | Stripe, MCP, `gh` |
| **Aide intégrée** | **[doc]** Claude Code : pour une ligne de commande inconnue, « pointing it at `--help` is enough ». **[amont]** Shopify : `shopify commands --json` liste les commandes, `shopify help <commande> --json` donne options et schéma du résultat, `--json-schema` donne aussi celui des erreurs. **[doc]** `wp cli cmd-dump` rend toutes les commandes en JSON. **[code]** `gh --json` sans argument liste les champs disponibles. | Shopify, `wp`, `gh` |

### Ce que les sources ajoutent à la liste du ticket

- **Borner la sortie.** **[doc]** Anthropic limite par défaut les réponses d'outil à 25 000 jetons dans Claude Code ; Claude Code avertit dès 10 000 jetons pour un outil MCP et range en fichier au-delà de 50 000 caractères. **[code]** `gh issue list` rend 30 éléments par défaut (`--limit`) et `gh api --paginate` va chercher le reste.
- **Séparer lecture et écriture dans le nom ou par une option.** **[doc]** `shopify store execute` : « Mutations are disabled by default. Re-run with `--allow-mutations` if you intend to modify store data. » **[amont]** `github-mcp-server --read-only` n'offre que les outils de lecture.
- **Dire qui pilote.** **[amont]** Le skill de Shopify demande à l'agent de préfixer ses commandes par `SHOPIFY_CLI_AGENT_INFO` (nom, version, fournisseur, modèle de l'agent) et `SHOPIFY_CLI_AGENT_IDS` (session, exécution). **[code]** Le serveur MCP de Studio adapte ses outils au client qui se présente (Codex ou un autre).
- **Garder la ligne de commande et les outils d'agent alignés.** **[code]** Studio a un test, `tool-command-parity.test.ts`, qui échoue quand une option est ajoutée à une commande sans l'être à l'outil d'agent correspondant, ou sans qu'une raison écrite l'en dispense. Raisons relevées : « Formats output for a terminal; the tool returns structured results », « A password the user types into the chat ends up in its history ».
- **Les conventions ne sont pas uniformes.** **[doc]** Sans terminal, `studio push` et `studio pull` « print the summary and continue » : la confirmation disparaît dans un script. **[doc]** `studio code --json` fait l'inverse et refuse à la place de l'absent. **[code]** `gh auth status --json` sort toujours avec zéro, même si l'authentification a un défaut.

## 2. Ligne de commande, serveur MCP, fichiers d'instructions

### Ce que chaque agent prend en charge

| | Claude Code | Codex |
|---|---|---|
| **Lancer une ligne de commande** | **[doc]** Oui, outil Bash. Autorisation par règles `Bash(préfixe *)`, un jeu de commandes de lecture intégré passe sans question. | **[doc]** Oui, dans le bac à sable. Autorisation par `prefix_rule` (expérimental) et politique d'approbation. |
| **Serveur MCP** | **[doc]** Oui : local (stdio), distant (HTTP, SSE, WebSocket). OAuth, portées locale, projet (`.mcp.json`) et utilisateur. Schémas d'outils chargés à la demande. Élicitation par formulaire et par lien. | **[doc]** Oui : local (stdio) et HTTP. OAuth (`codex mcp login`), jeton par variable d'environnement, listes d'outils permis ou interdits, approbation par outil. |
| **`AGENTS.md`** | **[doc]** Lu directement depuis la version 2.1.277, quand le dépôt n'a pas de `CLAUDE.md` ; sinon par import depuis `CLAUDE.md`. | **[doc]** Format natif : `~/.codex/AGENTS.md` puis un fichier par dossier, de la racine au dossier courant, 32 Kio au total par défaut. |
| **Skills** | **[doc]** `SKILL.md` au standard ouvert Agent Skills, dans `.claude/skills/` (projet) ou `~/.claude/skills/`. Aussi servis par un serveur MCP (extension Skills, version 2.1.331). | **[doc]** Même standard, dans `.agents/skills/` (dépôt) ou `~/.agents/skills/`. |
| **Plugin** | **[doc]** Regroupe skills, hooks, sous-agents et serveurs MCP. Son dossier `bin/` est ajouté au `PATH` : « `bin/` is how a plugin ships a command-line tool. » | **[doc]** « An installable bundle that can include skills and Model Context Protocol (MCP) servers », avec des hooks. |
| **Pilotage sans personne** | **[doc]** `claude -p`, sortie `json` ou `stream-json`, `--json-schema`, `--allowedTools`, mode `dontAsk` qui refuse tout ce qui demanderait une question. | **[doc]** `codex exec`, `--json` (JSON Lines), `--output-schema`, lecture seule par défaut. |

- **[doc]** Les deux emplacements de skills diffèrent (`.claude/skills` et `.agents/skills`). Claude Code précise qu'il ne lit rien sous `.agents/`.
- **[doc]** Le site `agents.md` décrit `AGENTS.md` comme « a README for agents », géré par l'Agentic AI Foundation sous la Linux Foundation. Sa liste d'outils compatibles cite Codex et ne cite pas Claude Code ; c'est la documentation de Claude Code qui établit la prise en charge.
- **[doc]** Le standard Agent Skills fixe un chargement en trois temps : nom et description au démarrage (environ 100 jetons), corps du `SKILL.md` à l'activation (moins de 5 000 jetons recommandés), fichiers joints à la demande.

### Ce que recommandent les éditeurs

- **[doc]** Anthropic, *Best practices* : « If that system has a CLI, that's usually the easiest way in. With `gh` installed and signed in, for example, Claude will open pull requests and read review comments without any explanation from you. […] For systems without a CLI, there's MCP. »
- **[doc]** Anthropic, *Extend Claude Code* : MCP et skill ne se remplacent pas. « MCP gives Claude purpose-built tools for an external system, with the connection and authentication handled by the server. Skills give Claude knowledge about how to use those tools effectively. »
- **[doc]** Coût en contexte chez Claude Code : `CLAUDE.md` ou `AGENTS.md` pèse dans chaque requête ; un skill ne pèse que par sa description tant qu'il n'est pas utilisé ; un serveur MCP ne charge que les noms d'outils, les schémas venant à la demande.
- **[doc]** Anthropic invite l'éditeur d'une ligne de commande à signaler son plugin : quand `CLAUDECODE` est posé, l'outil écrit une ligne `<claude-code-hint … />` sur sa sortie d'erreur, et Claude Code propose une fois l'installation. Réservé aux plugins de la place de marché officielle.
- **[doc]** OpenAI, *Build skills* : « Prefer instructions over scripts unless you need deterministic behavior or external tooling. » Depuis Codex CLI 0.176.0, seuls le nom et l'emplacement des skills sont dans la liste initiale ; le nom doit donc dire la tâche.
- **[doc]** OpenAI, *Model Context Protocol* : un serveur MCP doit placer l'essentiel de ses consignes dans les 512 premiers caractères de son champ `instructions`.
- **[doc]** OpenAI a retiré `codex mcp-server` : Codex ne s'expose plus lui-même comme serveur MCP, il reste client.
- **[doc]** La spécification MCP : « there SHOULD always be a human in the loop with the ability to deny tool invocations », et les annotations d'un outil sont à tenir pour non fiables hors serveur de confiance.
- Aucun passage de la documentation de Codex ne compare ligne de commande et MCP comme le fait celle de Claude Code. Voir « Ce qui n'a pas été établi ».

### Ce que font les éditeurs d'outils

- **[doc]** Stripe, Shopify et Studio recommandent tous trois le plugin comme voie d'installation, parce qu'il regroupe l'accès et les skills et se met à jour seul. Stripe : `claude plugin install stripe@claude-plugins-official`, `codex plugin add stripe@openai-curated`. Shopify : `shopify-ai-toolkit@claude-plugins-official`, `shopify@openai-curated`. Studio : son propre dépôt de plugins, `Automattic/studio-plugins`.
- **[doc]** `stripe agent setup` et la page **Agents** des réglages de Studio détectent les agents installés et y posent le plugin.
- **[amont]** Stripe a abandonné son serveur MCP local et sa boîte à outils d'agent (`@stripe/mcp`, `@stripe/agent-toolkit`) au profit du serveur hébergé et des skills.
- **[doc]** Studio : « Agent instruction files in a site tell an agent how to work with it, but only the MCP server gives the agent direct access to your sites. » Chaque site créé reçoit un `AGENTS.md`.

## 3. Ce que font les lignes de commande comparables

### WordPress Studio : ligne de commande, serveur MCP et assistant

- **[code]** Périmètre de `studio` 2.4.0 : `auth`, `create`, `list`, `start`, `stop`, `delete`, `status`, `push`, `pull`, `import`, `export`, `preview`, `config`, `blueprint`, `wp` (qui passe la main à `wp-cli` sur le site), `code` (l'assistant), `mcp` (le serveur pour agents), `ui`. Le dépôt ajoute `domain` et `checkpoint`.
- **[code]** Forme : `studio <verbe>` ou `studio <nom> <verbe>`, site désigné par `--path` ou par le dossier courant. Sorties : `--format table|json` sur `list` et `status`, `--format text|json` sur `delete`.
- **[code]** `studio mcp` démarre un serveur MCP local (stdio). L'aide donne la commande d'installation pour chaque agent : `claude mcp add --scope user wordpress-studio -- studio mcp`, `codex mcp add wordpress-studio -- studio mcp`.
- **[doc]** Le serveur signale à l'agent quels outils ne font que lire ou ne changent que l'ordinateur, « so agents like Codex don't ask for approval before each of those calls ». Avant une suppression, un envoi ou un rapatriement, il pose sa propre question dans l'application de l'agent ; les applications qui ne savent pas l'afficher s'en tiennent à leur propre approbation.
- **[code]** Cette question passe par l'élicitation MCP. Le serveur ne garde aucun état : l'agent rappelle l'outil avec la réponse.
- **[doc]** Le serveur sert des skills à la demande : par l'extension Skills de MCP quand le client la connaît, sinon par un outil `studio_instructions`.
- **[doc]** L'assistant, Studio Code, tourne dans l'application et dans le terminal (`studio code`). Deux réglages : « Ask for approval » (par défaut) et « Approve for me ». Une carte de confirmation nomme l'action, sa cible et ce qu'elle supprime ou remplace. Un point de restauration du site local est enregistré à chaque message, avant tout changement.
- **[doc]** `studio code --json "<message>"` joue un tour sans conversation et écrit ses événements en JSON. Personne ne pouvant répondre, l'assistant refuse chaque confirmation et le dit dans sa réponse.
- **[doc]** Sur un site en ligne, l'assistant lance `wp-cli` sur le serveur (SSH, ou site WordPress.com avec fonctions d'hébergement). Sur un site Pressable, il passe par l'API sans `wp-cli` ni fichiers. Il ne lance pas de commandes shell sur le serveur et ne modifie pas les fichiers de WordPress lui-même (`wp-admin/`, `wp-includes/`, `wp-config.php`).

### `wp-cli`

- **[doc]** Périmètre : tout WordPress (cœur, extensions, thèmes, contenus, utilisateurs, base de données, options). Forme : `wp <nom> <verbe>`, par exemple `wp post list`.
- **[doc]** Paramètres globaux communs à toutes les commandes : `--path`, `--url`, `--user`, `--ssh`, `--http`, `--quiet`, `--prompt`, `--skip-plugins`, `--debug`. Un fichier `wp-cli.yml` peut désactiver des commandes (`disabled_commands`) et nommer des installations (`@staging`, `@production`).
- **[doc]** En local, `wp-cli` charge WordPress depuis les fichiers et agit comme l'utilisateur donné par `--user` ; aucun jeton n'entre en jeu. À distance, `--ssh=[<utilisateur>@]<hôte>` relaie la commande au `wp` installé sur le serveur.
- **[amont]** Le dépôt `wp-cli/wp-cli` porte un `AGENTS.md`, destiné à ceux qui contribuent au code de l'outil.
- **[amont]** La commande `wp ability`, incluse dans `wp-cli`, liste, valide et exécute les « abilities » de WordPress 6.9. Chaque ability déclare un schéma d'entrée et trois indications, `readonly`, `destructive`, `idempotent`. L'adaptateur officiel `WordPress/mcp-adapter` expose ces mêmes abilities comme outils MCP ; elles sont privées tant qu'on ne les ouvre pas une à une.
- **[doc]** Relevé hors liste, parce qu'il s'agit d'une boutique : WooCommerce enregistre ses opérations comme abilities et les ouvre par MCP, en « developer preview ». « Local connections use WP-CLI, and remote connections use HTTPS with an Application Password for a user on that store. »

### Shopify CLI

- **[doc]** Périmètre : applications, thèmes, vitrines Hydrogen, et la boutique elle-même par le groupe `store`. Forme : `shopify [topic] [command]`.
- **[doc]** `shopify store auth --store <domaine> --scopes <portées>` ouvre l'autorisation et garde un jeton. `shopify store execute` exécute ensuite une requête ou une mutation GraphQL de l'API d'administration ; les mutations sont fermées sans `--allow-mutations`.
- **[doc]** La version 5.0 a refait les contrats JSON pour les consommateurs automatiques : objet nommé plutôt que tableau à la racine (`{"themes": []}`), statut `partial` ou `cancelled`, document d'erreur unique, champ `changed`.
- **[amont]** Le skill livré avec le plugin fixe une règle de conduite : avant toute commande qui authentifie, demande des portées, transmet des données, déploie, supprime ou lance une mutation, l'agent montre la commande exacte, la cible, les données transmises et les effets, « then obtain the user's explicit confirmation in a separate turn ». Il demande aussi les portées les plus étroites.
- **[doc]** Le serveur MCP de Shopify (`@shopify/dev-mcp`) sert la documentation et la validation de code. La gestion de la boutique passe par la ligne de commande.

### `gh`

- **[code]** Périmètre : dépôts, tickets, demandes de fusion, exécutions, publications, et `gh api` pour tout le reste de l'API. Forme : `gh <nom> <verbe>`. En préversion dans la 2.92.0 : `gh skill` (installer des skills d'agent depuis un dépôt) et `gh agent-task`.
- **[code]** Sorties : texte par défaut, `--json <champs>` avec choix des champs, `--jq` et `--template` sans outil externe. Variables utiles sans personne : `GH_TOKEN`, `GH_REPO`, `GH_HOST`, `GH_PROMPT_DISABLED`, `NO_COLOR`.
- **[amont]** GitHub publie aussi un serveur MCP, local ou distant. Il se limite par jeux d'outils (`--toolsets repos,issues`), par `--read-only`, et par un mode « lockdown » qui filtre le contenu écrit par des inconnus sur les dépôts publics. Le README précise que ce mode « is not an authorization boundary ».

### Stripe CLI

- **[doc]** Périmètre : connexion, environnements d'essai (`stripe sandbox`), écoute et déclenchement d'événements (`listen`, `trigger`), journaux (`logs tail`), toutes les ressources de l'API. Forme : `stripe <ressource> <opération>` (`stripe customers create`), ou la requête brute `stripe get|post|delete <chemin>`.
- **[doc]** `stripe sandbox create` fournit, sans compte, un environnement d'essai avec ses clés, valable sept jours : « This enables you, a coding agent, or an automated workflow to start building a Stripe integration immediately. »
- **[doc]** `stripe agent setup` installe plugin, skills et serveur MCP pour Claude Code, Codex, Cursor, Grok, Kiro et OpenClaw. Options `--json`, `--status`, `-y`.
- **[doc]** Le serveur MCP est hébergé (`https://mcp.stripe.com`), en OAuth. Certaines actions portent la mention « Human confirmation » : conversion de devises, envoi d'argent, transfert, création d'un remboursement.

### Tableau comparatif

| | WordPress Studio | `wp-cli` | Shopify CLI | `gh` | Stripe CLI |
|---|---|---|---|---|---|
| **Périmètre** | Sites locaux, aperçus, envoi et rapatriement, domaines | Tout WordPress, local ou par SSH | Applications, thèmes, et la boutique par `store execute` | Dépôts, tickets, fusions, API | API Stripe, événements, environnements d'essai |
| **Forme** | `studio <verbe>` | `wp <nom> <verbe>` | `shopify <topic> <commande>` | `gh <nom> <verbe>` | `stripe <ressource> <opération>` |
| **Sortie structurée** | `--format json` sur quelques commandes ; `code --json` en événements | `--format=json` et autres, `--fields` | `--json`, JSON Lines pour les flux, `--json-schema` | `--json <champs>`, `--jq` | JSON de l'API |
| **Liste des commandes pour machine** | Non établi | `wp cli cmd-dump` | `shopify commands --json` | Non établi | `stripe resources` |
| **Sans interaction** | Sans terminal, `push` continue et la connexion s'arrête | `--yes`, questions sur demande | `--no-input`, variables `SHOPIFY_FLAG_*` | `GH_PROMPT_DISABLED`, `GH_TOKEN` | Détection de l'absence de terminal à la connexion |
| **Essai à blanc** | `delete --dry-run`, `push --dry-run` | `search-replace --dry-run`, `ability validate` | Validation de configuration et de requêtes | `pr create --dry-run` | `agent setup --json` |
| **Écriture** | Corbeille, point de restauration, question avant suppression | `--yes` pour confirmer | `--allow-mutations`, `--force` | `--yes`, portée `delete_repo` à part | `--live`, `--confirm`, clé d'idempotence |
| **Serveur MCP** | Local, `studio mcp` | Adaptateur officiel sur les abilities | Documentation et validation seulement | Officiel, local ou distant | Hébergé, OAuth |
| **Skills et plugin** | Plugin, skills par site et globaux, `AGENTS.md` par site | Skills dans `WordPress/agent-skills` | Plugin, un skill `shopify` | `gh skill` en préversion | Plugin, catalogue de skills |
| **Assistant intégré** | Studio Code | Non relevé (`wp ai` appelle un modèle pour générer texte et image) | Non relevé | `gh copilot` en préversion | Non relevé |
| **Connexion** | Navigateur, puis jeton collé dans le terminal du marchand | Fichiers en local, SSH à distance | Navigateur, portées demandées | Navigateur et code à usage unique, trousseau | Navigateur et code d'appairage, trousseau |

## 4. S'authentifier sans manipuler de secret en clair

### Auprès d'un service local

- **[doc]** MCP : un serveur local (stdio) ne suit pas le parcours OAuth ; il doit « retrieve credentials from the environment ».
- **[doc]** Studio : les sites locaux sont utilisables sans connexion. La connexion à WordPress.com ne sert qu'aux sites en ligne, aux aperçus et aux domaines.
- **[doc]** `wp-cli` en local agit par les fichiers du site, sous l'identité donnée par `--user`. Il n'y a pas de secret à transmettre : le droit d'agir vient de l'accès au dossier.
- **[code]** Vendure 3.8.0 propose trois façons de porter l'identité (`authOptions.tokenMethod`) : `cookie`, `bearer` (jeton de session rendu à la connexion) et, depuis la 3.6.0, `api-key` : la mutation `createApiKey` rend une clé une seule fois, envoyée ensuite dans l'en-tête `vendure-api-key` ; seule son empreinte est gardée. Le projet configure `['bearer', 'cookie']` dans `apps/commerce/src/foundation-config.ts`.
- Comment une ligne de commande s'authentifierait auprès du moteur en atelier n'est pas établi. Voir la dernière section.

### Auprès d'un service distant

- **[code]** `gh auth login` : parcours dans le navigateur avec un code à usage unique ; le jeton est rangé « securely in the system credential store », avec repli sur un fichier en clair si aucun trousseau n'est disponible. Sans personne : variable `GH_TOKEN`.
- **[doc]** `stripe login` : la commande affiche un code d'appairage et ouvre le tableau de bord, où le marchand confirme et choisit les comptes, les environnements d'essai et le mode réel accessibles. Le trousseau du système garde les identifiants quand il existe.
- **[doc]** Pour un agent, `stripe login --non-interactive` rend en JSON l'adresse à ouvrir, le code et la commande suivante, puis s'arrête ; `stripe login --complete=<adresse>` attend l'accord et enregistre. Ce mode s'active seul quand l'entrée standard n'est pas un terminal.
- **[doc]** Studio : `studio auth login` exige un terminal où une personne tape. Lancé par un script ou un agent, il s'arrête avec « Login requires an interactive terminal. Run `studio auth login` in your own terminal. » La documentation ajoute : « WordPress Studio doesn't let an agent log in for you or handle your login token. »
- **[code]** Les consignes du serveur MCP de Studio le répètent à l'agent : « Do not run login for the user or ask for tokens in chat. Retry after the user confirms they are signed in. »
- **[doc]** MCP distant : OAuth 2.1. Le jeton va dans l'en-tête `Authorization`, jamais dans l'adresse ; le serveur n'accepte que les jetons émis pour lui et n'en relaie aucun autre.
- **[doc]** MCP, élicitation : un serveur ne doit pas demander par formulaire « passwords, API keys, access tokens, or payment credentials ». Il doit passer par un lien, pour que l'échange ne traverse pas l'agent.
- **[doc]** Claude Code range clés et jetons dans le trousseau de macOS quand il est disponible. Dans `.mcp.json`, une valeur sensible se réfère à une variable d'environnement (`${VAR}`) ; un `headersHelper` peut produire un en-tête à la connexion.
- **[doc]** Codex : `bearer_token_env_var` nomme la variable qui porte le jeton ; `codex mcp login <serveur>` lance OAuth. Ses propres identifiants vont dans `~/.codex/auth.json`, en clair, ou dans le trousseau selon `cli_auth_credentials_store`.
- **[doc]** Stripe, pour un agent autonome qui ne peut pas passer par OAuth : une clé d'API marquée « agent », avec les seules permissions utiles. À partir du 11 janvier 2027, son serveur MCP refusera les clés secrètes à accès complet et les clés restreintes non marquées.

### Les pièges nommés par les sources

- **[doc]** Le bac à sable de Claude Code laisse les commandes lire « most of your files, including many credentials ». Un jeton rangé dans un fichier en clair reste lisible par une commande que l'agent lance.
- **[doc]** OpenAI déconseille de poser `CODEX_API_KEY` ou `OPENAI_API_KEY` au niveau d'une tâche qui exécute du code venu du dépôt : scripts, tests et dépendances peuvent lire ces variables.
- **[code]** L'aide de `studio create` prévient qu'un mot de passe passé en argument « may be visible in process lists ». L'outil d'agent correspondant ne prend pas de mot de passe : il en génère un.
- **[à essayer]** `gh auth token` écrit le jeton sur la sortie standard. Un agent autorisé à lancer `gh` peut donc l'afficher, et le jeton entre alors dans la conversation.

## 5. Les garde-fous existants, rapprochés du projet

### Approbation avant écriture

- **[doc]** Claude Code : par défaut, toute commande shell demande un accord, sauf un jeu intégré de commandes de lecture ; toute modification de fichier aussi. Six modes vont de `default` à `bypassPermissions`. Les règles `deny` s'appliquent dans tous les modes. Un hook `PreToolUse` peut refuser un appel et dire pourquoi.
- **[doc]** Claude Code, pour un serveur MCP : un outil marqué `anthropic/requiresUserInteraction` est demandé à chaque appel, même en mode automatique, et refusé quand personne ne peut répondre. « Use this for tools whose permission prompt is itself the point. »
- **[doc]** Codex : deux couches, le bac à sable (ce qui est techniquement possible) et la politique d'approbation (quand demander). Pour MCP, `default_tools_approval_mode` vaut `auto`, `prompt`, `writes` ou `approve` ; `writes` demande pour tout outil non marqué en lecture seule. Un outil qui s'annonce destructeur demande toujours.
- **[doc]** Stripe, côté service : une clé marquée « agent » est soumise d'office à des règles d'approbation. L'action est suspendue, un relecteur désigné approuve ou refuse, et une action refusée ne change rien. Les règles portent sur le montant, sur l'auteur (membre ou clé d'agent) ou sur une cadence. Par le serveur MCP, l'agent reçoit une adresse ; le marchand y approuve ; l'agent doit relancer l'opération ; sans accord sous 24 heures, la demande expire.
- **[doc]** Studio : deux questions avant une suppression, un envoi ou un rapatriement. « The first prompt is the agent app's own approval for the tool. The second is WordPress Studio's question, which says what is deleted or replaced. »

### Portée limitée

- **[doc]** Par l'authentification : portées OAuth choisies à la connexion (Shopify `--scopes`, Stripe par compte et par environnement), clé d'agent aux permissions minimales, portée `delete_repo` de `gh` accordée à part.
- **[doc]** Par l'environnement : environnement d'essai par défaut et `--live` chez Stripe ; accès MCP et ligne de commande activables séparément pour le mode réel et pour l'essai, par un administrateur.
- **[amont]** Par le choix des outils : jeux d'outils et lecture seule du serveur MCP de GitHub ; abilities WordPress privées par défaut.
- **[doc]** Par le poste : bac à sable de Codex, dossiers de travail de Claude Code. Anthropic précise que son bac à sable « isn't a security boundary ».

### Journal

- **[doc]** MCP demande aux clients de « log tool usage for audit purposes ».
- **[doc]** Claude Code émet, par OpenTelemetry, un événement `tool_decision` par décision d'autorisation et un `tool_result` par appel ; le détail des commandes n'est journalisé que si `OTEL_LOG_TOOL_DETAILS` est activé. Codex a une télémétrie équivalente, sur option.
- **[doc]** Stripe : journaux de requêtes par clé ; sessions MCP et ligne de commande visibles et révocables par un administrateur ; `STRIPE_DEVICE_NAME` nomme l'appareil dans le tableau de bord.
- **[amont]** Shopify fait signer les commandes par l'agent (`SHOPIFY_CLI_AGENT_INFO`), à des fins de mesure.

### Ce que le projet a déjà

Lu dans `apps/commerce/src/plugins/operations/` et `packages/contracts/contracts.schema.json`. Tout est **[code]**.

- **Action proposée.** `proposeOperation` enregistre une action à l'état `awaiting_approval`, avec sa cible versionnée, sa capacité, son plafond de coût et un condensat de liaison (`bindingDigest`) calculé sur une forme canonique (`s12-c14n-v1`) de tout ce qui la définit : périmètre, acteur, cible, charge utile, connexion, budget.
- **Approbation.** `approveOperation` exige la permission `ApproveOperations`, le condensat exact de ce qui a été lu, et une échéance d'au plus 24 heures. Avant l'effet, `revalidate` recharge permissions, délégation, connexion et révision de la cible ; si quelque chose a changé, l'action revient à `awaiting_approval` avec l'erreur `APPROVAL_BINDING_CHANGED`.
- **Agent et autonomie déléguée.** Un compte d'agent est reconnu côté serveur (`s12_agent`). Il ne peut ni approuver, ni exécuter, ni administrer (`AGENT_AUTHORITY_FORBIDDEN`) et ne propose qu'avec une délégation (`AGENT_DELEGATION_REQUIRED`). La délégation liste des capacités, un plafond, une devise, un canal, une échéance d'au plus 24 heures, et se révoque. Le compte d'agent ne porte aucune permission d'écriture native (`assertAgentPermissions`).
- **Sans double effet.** La clé d'effet (`effectKey`) rend l'action existante si la proposition est identique, et refuse (`EFFECT_KEY_CONFLICT`) si elle diffère. Chaque opération porte une clé d'idempotence transmise au fournisseur.
- **Résultat incertain et reprise.** Après un envoi sans réponse, l'opération passe à `uncertain` avec la consigne `reconcile_first` : seule une recherche d'état est permise, pas un second envoi.
- **Erreurs.** Format commun `{code, retry, message}`, où `retry` vaut `never`, `reconcile_first` ou `after_revalidation`. Dans le module, le message reprend le code.
- **Journal et dossier d'action.** Chaque changement d'état écrit un événement dans une sortie durable (`operations.proposed`, `approved`, `dispatched`, `succeeded`, `blocked`, `uncertain`, `reconciled`). `operationDossiers` rend l'action, ses approbations et ses réservations de budget, pour les 100 dossiers les plus récents du canal.
- **Limites écrites dans la livraison S12.** Un seul effet par dossier. Approbation humaine exigée, « y compris pour un agent délégué ». Les cibles commerciales (produit, variante, prix, stock, commande, paiement, client) sont refusées (`COMMERCIAL_ADAPTER_NOT_VERIFIED`). Les connexions n'existent qu'en simulation.
- **Surface.** Sept mutations et trois requêtes de l'API d'administration GraphQL, en JSON. L'extension du Dashboard lit le dossier ; l'approbation n'est appelée que par l'API, dans les tests.

### Rapprochement

| Garde-fou relevé ailleurs | Équivalent dans le projet | Écart constaté |
|---|---|---|
| Stripe : action d'agent suspendue jusqu'à l'accord d'un relecteur, expiration à 24 h | Action proposée, `approveOperation`, échéance d'au plus 24 h | Stripe décide par règles (montant, auteur, cadence) ; le projet demande toujours un accord |
| Stripe : le marchand approuve dans le tableau de bord, par un lien que l'agent transmet | Approbation par un membre ayant `ApproveOperations`, jamais par l'agent | Aucun écran d'approbation hors de l'API |
| Stripe : l'agent relance l'opération après l'accord | `executeOperation`, réservée à un membre ou à un worker de confiance | L'agent du projet ne peut pas exécuter lui-même |
| Shopify : mutations fermées sans `--allow-mutations` ; GitHub : `--read-only` | Le compte d'agent n'a que `ReadOperations`, `ProposeOperations` et `ApplyOperations` (capacité d'un adaptateur, sans mutation native de Vendure) | Aucun |
| Portées OAuth, clé d'agent aux permissions minimales | Délégation : capacités, plafond, canal, échéance, révocation | La délégation dure au plus 24 h ; une clé d'agent Stripe est durable |
| Stripe : clé d'idempotence 24 h, paramètres comparés | Clé d'effet et condensat de liaison | La clé d'effet n'a pas d'expiration relevée |
| MCP : `idempotentHint`, `readOnlyHint`, `destructiveHint` | Mode de l'adaptateur (`transactional` ou `external`), permission par capacité | Aucune indication de ce type n'est exposée à un client |
| Shopify : document d'erreur avec type et code stable | `{code, retry, message}` | Le message n'ajoute rien au code |
| Studio : point de restauration avant changement ; Corbeille | Cible versionnée, révision comparée avant l'effet | Aucun retour arrière relevé dans le module |
| Essai à blanc (`--dry-run`) | L'action proposée est elle-même consultable avant application | Pas de calcul d'effet sans proposition enregistrée |
| Journal d'audit, session révocable | Sortie durable d'événements, dossier d'action, acteur et délégation inscrits dans le contexte | L'acteur est un identifiant d'agent libre ; ni le modèle ni la session ne sont inscrits |

## Ce qui n'a pas été établi

- **Aucun essai réel.** Aucun agent n'a été lancé contre ces outils. Tout ce qui est marqué [à essayer] reste une déduction : l'effet de la forme des commandes sur les règles d'autorisation, le blocage réseau de Codex vers `localhost`, le comportement d'une question posée dans le shell de Claude Code.
- **Outils non exécutés.** Stripe CLI, Shopify CLI et `wp-cli` sont décrits d'après leur documentation. Les codes de sortie de Stripe CLI et de Studio ne figurent pas dans les pages lues.
- **Écart de version de Studio.** L'aide vient de la 2.4.0 installée, la documentation décrit la 2.7.0, le code a été lu sur la branche principale.
- **Où Studio range le jeton WordPress.com** sur le disque : non relevé.
- **Position d'OpenAI sur « ligne de commande ou MCP ».** Aucune phrase équivalente à celle d'Anthropic n'a été trouvée dans la documentation de Codex.
- **Coût comparé en jetons** d'une ligne de commande et d'un serveur MCP pour une même tâche : aucun chiffre de source primaire, rien de mesuré.
- **Révision MCP `2026-07-28`.** Claude Code la parle avec son second moteur client ; la prise en charge par Codex n'a pas été vérifiée. L'extension Skills de MCP et l'élicitation par lien dépendent du client.
- **Authentification auprès du moteur en atelier.** Vendure offre trois méthodes ; laquelle convient à une ligne de commande locale, et où ranger une clé sur le Mac, n'a pas été examiné. Aucun des outils étudiés ne fait tourner en local un serveur à comptes comparable.
- **Accès à la boutique en ligne** par un agent sans navigateur sur la machine (serveur distant, session lancée ailleurs) : seuls Stripe (`--non-interactive`) et Codex (`--no-browser`) documentent ce cas.
- **Autres agents.** Cursor, Gemini CLI, Antigravity et les autres agents cités par les éditeurs n'ont pas été étudiés.
- **Windows et Linux** n'ont pas été regardés.
- **`gh repo delete --help`** n'a pas pu être lu sur le poste : le garde de commandes l'a bloqué. Le passage vient du manuel en ligne.
- **Le terme « Ligne de commande »** n'a pas de définition dans le glossaire de `main`.

## Sources

Toutes lues le 19 décembre 2026.

**Claude Code** (Anthropic)

- [Best practices](https://code.claude.com/docs/en/best-practices), section « Connect the tools Claude needs »
- [Extend Claude Code](https://code.claude.com/docs/en/features-overview), comparaison MCP et skill, coûts en contexte
- [Tools reference](https://code.claude.com/docs/en/tools-reference), comportement de l'outil Bash
- [Configure permissions](https://code.claude.com/docs/en/permissions) et [Choose a permission mode](https://code.claude.com/docs/en/permission-modes)
- [Connect Claude Code to tools via MCP](https://code.claude.com/docs/en/mcp)
- [Extend Claude with skills](https://code.claude.com/docs/en/skills)
- [How Claude remembers your project](https://code.claude.com/docs/en/memory), section `AGENTS.md`
- [Run Claude Code programmatically](https://code.claude.com/docs/en/headless)
- [Recommend your plugin from your CLI](https://code.claude.com/docs/en/plugins/cli-hints) et [Add components to a plugin](https://code.claude.com/docs/en/plugins/components)
- [Automate actions with hooks](https://code.claude.com/docs/en/hooks-guide), [Bash sandboxing overview](https://code.claude.com/docs/en/sandboxing), [Security](https://code.claude.com/docs/en/security), [Monitoring](https://code.claude.com/docs/en/monitoring-usage)
- [Writing effective tools for AI agents](https://www.anthropic.com/engineering/writing-tools-for-agents), 11 septembre 2025

**Codex** (OpenAI)

- [Custom instructions with AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
- [Build skills](https://learn.chatgpt.com/docs/build-skills) et [Skills & Plugins](https://learn.chatgpt.com/docs/skills-and-plugins)
- [Model Context Protocol](https://learn.chatgpt.com/docs/extend/mcp) et [Codex MCP server removal](https://learn.chatgpt.com/docs/mcp-server)
- [Agent approvals & security](https://learn.chatgpt.com/docs/agent-approvals-security) et [Rules](https://learn.chatgpt.com/docs/agent-configuration/rules)
- [Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode)
- [Authentication](https://learn.chatgpt.com/docs/auth)

**MCP et formats ouverts**

- [Spécification MCP 2026-07-28, Tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
- [Authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- [Elicitation](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation)
- [Schema](https://modelcontextprotocol.io/specification/2026-07-28/schema), `ToolAnnotations`
- [Agent Skills, specification](https://agentskills.io/specification)
- [AGENTS.md](https://agents.md/)

**WordPress Studio et `wp-cli`**

- [WordPress Studio CLI](https://wordpress.studio/docs/cli/)
- [WordPress Studio Code](https://wordpress.studio/docs/studio-code/)
- [MCP on WordPress Studio](https://wordpress.studio/docs/mcp-on-studio/) et [Connect Claude Code](https://wordpress.studio/docs/mcp-on-studio/claude-code/)
- [Agent Skills in WordPress Studio](https://wordpress.studio/docs/agent-skills-wordpress-studio/)
- Dépôt [`Automattic/studio`](https://github.com/Automattic/studio), commit `b81ecec089` : `apps/cli/ai/runtimes/mcp/index.ts`, `apps/cli/ai/runtimes/mcp/served-tool.ts`, `apps/cli/ai/tests/tool-command-parity.test.ts`, `apps/cli/ai/deny-prompts.ts`, `apps/cli/commands/site/delete.ts`
- Manuel de `wp-cli`, lu dans le dépôt [`wp-cli/handbook`](https://github.com/wp-cli/handbook) : [`references/config.md`](https://github.com/wp-cli/handbook/blob/main/references/config.md), [`guides/running-commands-remotely.md`](https://github.com/wp-cli/handbook/blob/main/guides/running-commands-remotely.md), [`commands/search-replace.md`](https://github.com/wp-cli/handbook/blob/main/commands/search-replace.md), [`commands/cli/cmd-dump.md`](https://github.com/wp-cli/handbook/blob/main/commands/cli/cmd-dump.md), [`commands/post/list.md`](https://github.com/wp-cli/handbook/blob/main/commands/post/list.md), [`references/internal-api/wp-cli-error.md`](https://github.com/wp-cli/handbook/blob/main/references/internal-api/wp-cli-error.md), [`references/internal-api/wp-cli-confirm.md`](https://github.com/wp-cli/handbook/blob/main/references/internal-api/wp-cli-confirm.md)
- Dépôts [`wp-cli/wp-cli`](https://github.com/wp-cli/wp-cli) (`AGENTS.md`), [`wp-cli/ability-command`](https://github.com/wp-cli/ability-command), [`wp-cli/ai-command`](https://github.com/wp-cli/ai-command), [`WordPress/mcp-adapter`](https://github.com/WordPress/mcp-adapter), [`WordPress/agent-skills`](https://github.com/WordPress/agent-skills)
- [WooCommerce, MCP](https://developer.woocommerce.com/docs/features/mcp/)

**Shopify**

- [Shopify CLI](https://shopify.dev/docs/api/shopify-cli)
- [`store execute`](https://shopify.dev/docs/api/shopify-cli/store/store-execute) et [`store auth`](https://shopify.dev/docs/api/shopify-cli/store/store-auth)
- [Migrate to Shopify CLI 5.0](https://shopify.dev/docs/api/shopify-cli/migrate/5-0)
- [Shopify AI Toolkit](https://shopify.dev/docs/apps/build/ai-toolkit)
- [CI/CD pour les thèmes](https://shopify.dev/docs/storefronts/themes/tools/cli/ci-cd)
- Dépôt [`Shopify/Shopify-AI-Toolkit`](https://github.com/Shopify/Shopify-AI-Toolkit), `skills/shopify/references/use-shopify-cli.md`

**GitHub**

- Aide intégrée de `gh` 2.92.0 : `gh help exit-codes`, `gh help formatting`, `gh help environment`, `gh auth login --help`, `gh pr create --help`, `gh pr merge --help`, `gh api --help`, `gh skill --help`
- [Manuel de `gh repo delete`](https://cli.github.com/manual/gh_repo_delete)
- Dépôt [`github/github-mcp-server`](https://github.com/github/github-mcp-server), README

**Stripe**

- [Stripe CLI reference](https://docs.stripe.com/cli)
- [Using Stripe API keys](https://docs.stripe.com/stripe-cli/keys)
- [Model Context Protocol (MCP)](https://docs.stripe.com/mcp)
- [API keys](https://docs.stripe.com/keys), section « API keys for autonomous agents »
- [Set up two-party approvals](https://docs.stripe.com/account/approvals)
- [Idempotent requests](https://docs.stripe.com/api/idempotent_requests)
- [Agent plugins for Stripe](https://docs.stripe.com/agents/plugin) et [Agents and AI on Stripe](https://docs.stripe.com/building-with-llms)
- Dépôt [`stripe/ai`](https://github.com/stripe/ai), README

**Projet**

- `apps/commerce/src/plugins/operations/` : `operations.plugin.ts`, `operations.service.ts`, `authority.ts`, `journal.ts`, `budget.ts`, `canonical.ts`, `contracts.ts`, `types.ts`
- `packages/contracts/contracts.schema.json`
- `docs/livraisons/S12/RESULTAT.md` et `docs/pilotage/missions/S12-operations.md`
- `apps/commerce/src/foundation-config.ts`
- `node_modules/@vendure/core/dist/config/vendure-config.d.ts` et `api-key-strategy/`, version 3.8.0
- `docs/produit/GLOSSARY.md`, section « Amélioration et agents »
