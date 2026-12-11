# Le Dashboard Vendure 3.8 peut-il s'afficher en français ?

Recherche du 12 décembre 2026 pour le ticket [#26](https://github.com/Lavic69/E-com-system-AI/issues/26). Elle complète la recherche sur la coque (`docs/recherche/coque-dashboard-vendure.md`, branche `research/coque-dashboard-vendure`) et ne reprend pas ce qu'elle établit sur le menu.

## Réponse courte

**Oui. Le paquet 3.8.0 contient une traduction française qui couvre environ 93 % des textes de la coque et des pages natives.** Le menu, les listes, les fiches, les états de commande et le menu du compte sont traduits.

Si l'administration s'affiche en anglais, c'est parce que la langue d'interface est un réglage personnel de chaque administrateur, dont la valeur de départ est `en`, écrite en dur dans le code. **Les options `defaultLanguage` et `defaultLocale` de notre `vite.config.mts` ne sont lues nulle part à l'exécution** : elles n'ont aucun effet. La langue du navigateur n'est pas consultée non plus.

Quatre points pèsent sur la suite :

1. **Aucun réglage de configuration n'ouvre l'administration en français.** Il faut soit que chaque administrateur choisisse sa langue une fois, soit ajouter un mécanisme à nous (extension qui force le réglage, ou correctif du paquet).
2. **Notre `availableLocales: ['fr-BE', 'en-US']` est dans un mauvais format.** Vendure attend des codes de région (`BE`, `US`). Choisir « fr-BE » dans le dialogue produit l'étiquette invalide `fr-fr-BE`, que `Intl` refuse avec une erreur.
3. **Les dates, nombres et montants suivent la langue d'interface et la région choisie**, pas le navigateur. Une fois le français activé, les dates passent à `14/03/2025`.
4. **La 3.8.0 perd le réglage de langue d'un administrateur qui se connecte depuis un autre navigateur** (bogue amont corrigé en 3.8.1).

## Méthode et niveaux de preuve

- Paquet lu, en lecture seule : `@vendure/dashboard` 3.8.0 installé dans `node_modules`. Sauf mention contraire, les chemins `src/…` et `dist/…` sont ceux de ce paquet. `@vendure/core` 3.8.0 pour les messages du serveur.
- Documentation officielle au tag `v3.8.0` du dépôt `vendurehq/vendure` et issues du dépôt amont.
- Le Dashboard n'a pas été lancé. Rien ici n'est vérifié à l'écran. Les comportements de `Intl` ont été essayés dans Node (même moteur que Chrome), hors de l'application.

| Marque | Sens |
|---|---|
| **[code]** | Lu dans le code du paquet installé |
| **[mesuré]** | Compté ou exécuté hors de l'application (catalogues `.po`, `Intl` dans Node) |
| **[doc]** | Affirmé par la documentation, pas recoupé dans le code |
| **[amont]** | Issue ou PR du dépôt `vendurehq/vendure` |
| **[à essayer]** | Déduit de la lecture, à confirmer sur écran avant de s'y fier |

## 1. La traduction française fournie

- **[code]** Le Dashboard utilise Lingui 5. Les catalogues sont des fichiers `.po`, un par langue, dans `src/i18n/locales/`. Il y en a 28, dont `fr.po`. La liste est déclarée dans `lingui.config.js` (langue source : `en`).
- **[mesuré]** `fr.po` contient les mêmes 1 487 messages actifs que `en.po`. 1 387 ont une traduction, 100 ont un `msgstr` vide : **93,3 % de couverture**. 33 autres traductions sont identiques à l'anglais, à juste titre (« Type », « Options », « Total », « Marketing », « Collections », « Stock »).
- **[mesuré]** Les libellés signalés par l'inventaire sont traduits : « Insights » → « Aperçus », « Catalog » → « Catalogue », « Sales » → « Ventes », « Orders » → « Commandes », « Customers » → « Clients », « Settings » → « Paramètres », « System » → « Système ». Les états de commande, de paiement et d'expédition aussi (`src/i18n/common-strings.ts`, par exemple `orderState.PaymentSettled` → « Paiement réglé »).
- **[mesuré]** Répartition des 100 textes non traduits, par zone du code :

| Zone | Non traduits / total |
|---|---|
| Composants partagés (`src/lib/components/shared` : médias, sélecteur de client, adresses, affectation aux canaux) | 47 / 234 |
| Commandes (surtout le dialogue de remboursement) | 15 / 269 |
| Variantes de produit | 12 / 47 |
| Canaux | 8 / 31 |
| Médias | 7 / 34 |
| Clients (création de compte, vérification) | 6 / 77 |
| Profil | 4 / 17 |
| Champs de saisie, coque | 3 / 81 |

Un texte utilisé dans deux zones est compté dans chacune : la somme dépasse 100.

- **[doc]** Un `msgstr` vide retombe sur le texte anglais à l'exécution. Source : guide « Localization » au tag v3.8.0, <https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/extending-the-dashboard/localization/index.mdx>. Le code le confirme côté extensions (`dist/vite/vite-plugin-translations.js`, `fallbackLocales: { default: sourceLocale }`).
- **[code]** Le serveur a aussi ses messages français : `@vendure/core/dist/i18n/messages/fr.json`. Le Dashboard lui envoie la langue d'interface dans l'en-tête `Accept-Language` (`src/lib/graphql/api.ts`, `buildRequestHeaders`), pour que les messages d'erreur et les descriptions venant du serveur arrivent dans cette langue. La couverture de `fr.json` n'a pas été mesurée.

## 2. Comment se choisit la langue d'interface

### Le mécanisme

- **[code]** La langue d'interface est le champ `displayLanguage` des réglages de l'utilisateur ; la région est `displayLocale`. Leurs valeurs de départ sont écrites en dur : `displayLanguage: 'en'`, `displayLocale: undefined` (`src/lib/providers/user-settings.tsx`, `defaultSettings`).
- **[code]** Au démarrage, l'application charge d'abord le catalogue `en` (`src/lib/providers/i18n-provider.tsx`, `defaultLocale = 'en'`, appelé depuis `src/app/main.tsx`), puis active la langue de `settings.displayLanguage` (`main.tsx`, `InnerApp`, via `src/lib/hooks/use-ui-language-loader.ts`).
- **[code]** L'administrateur change ce réglage dans le menu du compte, en bas de la barre latérale : entrée « Language », qui ouvre le dialogue « Select display language » avec deux listes, « Display language » et « Locale », et un aperçu du format des dates et des prix (`src/lib/components/layout/nav-user.tsx`, `language-dialog.tsx`). Le changement est immédiat, sans rechargement.
- **[code]** Les réglages sont gardés à deux endroits : le `localStorage` du navigateur (clé `vendure-user-settings`, `src/lib/storage-keys.ts`) et, côté serveur, le magasin de réglages de Vendure sous la clé `vendure.dashboard.userSettings`, de portée « utilisateur » (`dist/plugin/dashboard.plugin.js`). Notre serveur déclare bien le `DashboardPlugin` (`apps/commerce/src/plugins/index.ts`), donc la copie serveur existe.

### Ce qui ne joue aucun rôle

- **[code]** **`i18n.defaultLanguage` et `i18n.defaultLocale` du plugin Vite ne sont lus par aucun code d'exécution.** `dist/vite/utils/ui-config.js` les place dans le module `virtual:vendure-ui-config`, mais dans `src/` le seul lecteur de `uiConfig.i18n` est `language-dialog.tsx`, qui n'utilise que `availableLanguages` et `availableLocales`. Les fichiers au tag `v3.8.0` et sur `master` ont la même valeur de départ `'en'` (`packages/dashboard/src/lib/providers/user-settings.tsx`).
- **[doc]** La description de l'option annonce pourtant « The default language for the Admin UI » et, pour la région, « If not set, the browser default locale will be used » (`dist/vite/vite-plugin-ui-config.d.ts`, `I18nConfig`). Le code ne fait ni l'un ni l'autre. Aucune issue amont ne signale cet écart (recherches « dashboard defaultLanguage » et « display language » du 12 décembre 2026).
- **[code]** `availableLanguages` et `availableLocales` servent uniquement à remplir les deux listes du dialogue.
- **[code]** La langue du navigateur n'est pas consultée : aucun `navigator.language` dans `src/`.
- **[code]** La configuration du serveur (`apps/commerce/src/vendure-config.ts`) ne règle pas la langue d'interface. Les langues de Vendure côté serveur concernent le contenu (section 5).

### Deux défauts à connaître dans notre installation

- **[code] [mesuré]** **Format de `availableLocales`.** Notre `vite.config.mts` déclare `availableLocales: ['fr-BE', 'en-US']` et `defaultLocale: 'fr-BE'`. Vendure attend des codes de région : sa liste par défaut est `'BE'`, `'FR'`, `'US'`… (`dist/vite/constants.js`, `defaultAvailableLocales`). L'étiquette de format est construite en collant langue et région (`src/lib/hooks/use-display-locale.ts` : `[language, locale].join('-')`). Français + « fr-BE » donne `fr-fr-BE`, que `Intl.DisplayNames` et `Intl.DateTimeFormat` refusent avec `RangeError: Incorrect locale information provided` (essayé dans Node). Ce hook est appelé à la racine de l'application (`main.tsx`, `InnerApp`).
- **[à essayer]** Conséquence probable : choisir une région dans le dialogue actuel fait planter l'affichage, et le réglage fautif reste enregistré. À ne pas essayer sur une session partagée. Correction : `availableLocales: ['BE', 'FR', …]`.
- **[amont]** **Perte du réglage en 3.8.0.** Sur la page de connexion, la lecture des réglages serveur échoue (personne n'est connecté) ; depuis la 3.8.0 le Dashboard prend alors la copie locale du navigateur pour référence et l'enregistre par-dessus les réglages de l'administrateur après connexion. Un administrateur qui a choisi le français puis se connecte depuis un navigateur vierge repasse en anglais, et sa préférence serveur est écrasée. Issue [#5595](https://github.com/vendurehq/vendure/issues/5595), corrigée par la PR [#5644](https://github.com/vendurehq/vendure/pull/5644), fermée le 23 octobre 2026, jour de la 3.8.1. Suite dans [#5646](https://github.com/vendurehq/vendure/issues/5646) (PR #6035, fermée le 1er décembre 2026). **[code]** Le code fautif est bien présent dans le paquet installé (`user-settings.tsx`, branche `else if (serverSettingsErrored)`).
- **[code]** Avant connexion, seul le `localStorage` compte : sur un navigateur vierge, la page de connexion est en anglais (ses formulaires sont pourtant traduits, `src/lib/components/login/`).

### Ouvrir l'administration en français : les options

Aucune n'est un simple réglage. Le choix revient au porteur du projet.

| Option | Ce qu'on change | Compromis |
|---|---|---|
| **A. Réglage manuel** | Rien. Chaque administrateur choisit « Français » et « Belgique » une fois dans le menu du compte | Zéro code. À refaire par navigateur tant qu'on est en 3.8.0. Page de connexion en anglais sur un navigateur vierge. Demande d'abord de corriger `availableLocales` |
| **B. Extension qui force le français** | Un fournisseur personnalisé (`providers` d'une extension, `src/lib/framework/extension-api/custom-providers.ts`) appelle `setDisplayLanguage('fr')` et `setDisplayLocale('BE')` ; `useUserSettings` est public (`src/lib/index.ts`) | API publique, résiste aux mises à jour. Administration en français pour tous, sans choix. Un bref affichage anglais au chargement et la page de connexion restent possibles. **[à essayer]** |
| **C. Correctif du paquet** | Modifier `defaultSettings` (`'fr'`, `'BE'`) et `defaultLocale` de `i18n-provider.tsx` par un correctif appliqué à l'installation | Français dès la page de connexion, l'administrateur garde le choix. À reporter à chaque montée de version. **[à essayer]** |
| **D. Monter en 3.8.1 ou plus** | Version du paquet | Ne met pas le français par défaut, mais rend le choix de l'option A durable d'un navigateur à l'autre. Se combine avec A, B ou C |

L'option A est la plus simple et suffit pour relire l'inventaire d'écrans en français. Dans tous les cas, les lignes `defaultLanguage` et `defaultLocale` de `vite.config.mts` peuvent rester mais ne font rien, et `availableLanguages: [fr, en]` limite utilement la liste du dialogue.

## 3. Comment une extension ajoute ou corrige des traductions

### Ajouter les textes d'une extension

- **[doc]** Méthode officielle, depuis la 3.5.1 : entourer les textes avec `<Trans>` ou `` t`…` `` (`@lingui/react/macro`), déclarer un `lingui.config.js` à la racine du projet, lancer `npx lingui extract`, puis remplir les `.po` produits. Source : guide « Localization » cité plus haut.
- **[code]** Le plugin Vite cherche tous les `**/*.po` dans le dossier de l'entrée `dashboard` de chaque plugin Vendure actif (`dist/vite/vite-plugin-translations.js`, `getPluginTranslations` ; `dist/vite/utils/get-dashboard-paths.js`). Chez nous, ces dossiers sont `apps/dashboard/src/extensions/` (plugin `foundation`) et ses sous-dossiers (`measurement`, `publication`, etc.). Le nom du fichier donne la langue : `fr.po`, `en.po`.
- **[code]** Les macros Lingui de nos extensions sont compilées automatiquement (`dist/vite/vite-plugin-lingui-babel.d.ts`).
- **[code]** Nos extensions sont en français en dur et n'utilisent pas Lingui (aucun import `@lingui` dans `apps/dashboard/src`). Un texte absent du catalogue s'affiche tel quel, quelle que soit la langue d'interface. Tant que l'administration est seulement en français, il n'y a rien à faire. Passer par Lingui ne servirait que pour offrir l'anglais.

### Corriger ou compléter une traduction native

- **[code]** Les traductions des extensions sont fusionnées par-dessus celles du Dashboard : `return { ...messages, ...pluginTranslationsForLocale }` (`src/lib/lib/load-i18n-messages.ts`). À identifiant égal, l'extension gagne.
- **[à essayer]** Un `fr.po` placé dans `apps/dashboard/src/extensions/i18n/` devrait donc permettre de remplir les 100 textes vides et de corriger une traduction qui ne convient pas (« Aperçus », par exemple). Deux précautions lues dans le code : garder tous les `.po` d'un plugin dans un seul dossier (le catalogue est déduit du premier fichier trouvé, `getLinguiCatalogs`), et reprendre le `msgid` anglais exact. Pour les 168 messages à identifiant explicite, dont les titres du menu, il faut aussi recopier la ligne `#. js-lingui-explicit-id` de `fr.po`.
- **[code]** Pour les libellés du menu, il existe une voie plus directe : les titres passent par `i18n.t(item.title)` (`src/lib/components/layout/nav-main.tsx`) et un titre inconnu du catalogue s'affiche tel quel. Renommer une entrée native avec un titre français suffit ; le mécanisme de renommage est décrit dans la recherche sur la coque (section 2).
- **[doc]** Voie amont : proposer les traductions manquantes par une PR sur `packages/dashboard/src/i18n/locales/fr.po` (même guide, « Contributing a translation of the Dashboard itself »).

## 4. Ce qui reste en anglais, et le format des dates et des montants

### Textes qui restent en anglais avec le français activé

- **[mesuré]** Les 100 textes sans traduction (tableau de la section 1), surtout dans les médias, le remboursement, la création de client et les variantes.
- **[code]** Des textes écrits en dur, hors catalogue. Un relevé par motif en trouve 23 dans `src/lib/components`, `src/lib/framework` et `src/app/routes` ; le relevé n'est pas exhaustif. Exemples : le libellé « Administration » du groupe bas du menu (`nav-main.tsx`), le bouton « Close » et les invites « Select a language », « Select a locale » du dialogue de langue (`language-dialog.tsx`), « Select language » (`content-language-selector.tsx`), « Starts: » et « Ends: » (`src/lib/components/data-input/default-relation-input.tsx`), le message « An error occurred: … » (`main.tsx`).
- **[code]** Le lien « Explore Platform & Cloud » et la mention de version du menu du compte (voir la recherche sur la coque).
- **[à essayer]** Les textes venant du serveur ou des données : codes et descriptions saisis en anglais (canaux, rôles, zones, modes de livraison), libellés de champs personnalisés sans traduction française dans la configuration, messages d'erreur absents de `fr.json`.

### Dates, nombres, montants

- **[code]** Tous les formats passent par une seule étiquette, `bcp47Tag`, calculée à partir de la langue d'interface et de la région choisie (`use-display-locale.ts`). Sans région, l'étiquette est la langue seule (`fr`). Elle alimente `useLocalFormat` (`src/lib/hooks/use-local-format.ts` : `formatDate`, `formatRelativeDate`, `formatNumber`, `formatCurrency`), le composant de date des listes (`src/lib/components/data-display/date-time.tsx` via `src/lib/providers/format-bridge.tsx`), le champ de saisie d'un montant et le calendrier (`src/lib/components/data-input/datetime-input.tsx`).
- **[code]** Le format suit donc **la langue d'interface, affinée par la région**, et non le navigateur ni la langue du canal. C'est ce qui explique les dates américaines de l'inventaire : langue `en`, pas de région.
- **[mesuré]** Avec `fr` : `14/03/2025` et `1 234,50 €`. Avec `fr-BE` : `14/03/25` en date courte et `1 234,50 €`. Avec `en` : `3/14/25`.
- **[code]** La devise affichée vient des données (devise de la commande ou du canal). Seule sa mise en forme suit la langue.
- **[code]** Exceptions qui suivent le navigateur, par un `toLocaleString()` sans argument : la date de dernière utilisation d'une clé d'API (`src/app/routes/_authenticated/_api-keys/api-keys.tsx`), les dates dans les descriptions d'opérations configurables (`src/lib/components/shared/configurable-operation-input.tsx`, `configurable-operation-description.ts`), les bornes de date des messages de validation (`src/lib/framework/form-engine/form-schema-tools.ts`), les nombres animés (`src/lib/components/shared/animated-number.tsx`).
- **[amont] [code]** **Risque en français : la saisie des montants refuse la virgule.** Le champ n'accepte que les chiffres et le point (`src/lib/components/data-input/money-input.tsx`, test `/^[0-9.]*$/`). Taper `1,50` donne `150`, enregistré 150,00 €, sans avertissement. Issue [#5969](https://github.com/vendurehq/vendure/issues/5969), ouverte, présente en 3.8.0 comme en 3.8.2. Elle touche les pages natives de prix, de livraison et de promotion.
- **[code]** Nos extensions formatent à part, avec `'fr-BE'` ou `'fr-FR'` écrit en dur (`apps/dashboard/src/extensions/measurement/model.ts`, `operations/dossier.tsx`, `publication/*.tsx`). Elles ne suivent donc pas le réglage du Dashboard, et mélangent deux régions. `useLocalFormat` est public et donnerait un format unique.

## 5. Langue d'interface et langue de contenu

Ce sont deux réglages séparés du même administrateur.

| | Langue d'interface | Langue de contenu |
|---|---|---|
| Réglage | `displayLanguage` (+ `displayLocale`) | `contentLanguage` |
| Ce qu'elle change | Les textes du Dashboard, le format des dates et des montants, la langue des messages du serveur | La traduction des données lues et modifiées : nom et description des produits, collections, facettes |
| Où on la choisit | Menu du compte, en bas de la barre latérale | Sélecteur de canal, en haut de la barre latérale, et sélecteur de langue des fiches |
| Langues proposées | `availableLanguages` du plugin Vite | Langues du canal actif (`availableLanguageCodes`), elles-mêmes prises dans les langues du serveur |
| Transmise au serveur par | En-tête `Accept-Language` | Paramètre d'URL `languageCode` |

- **[code]** « Language: French » dans le sélecteur de canal est la **langue de contenu** (`src/lib/components/layout/channel-switcher.tsx` : `<Trans>Language: {formatLanguageName(contentLanguage)}</Trans>`). Le libellé est en anglais et le nom de la langue aussi (« French ») parce que l'interface est en anglais : `formatLanguageName` nomme les langues dans la langue d'interface. En français, le libellé devient « Langue : français » **[mesuré]** (`fr.po`, `Language: {0}` → `Langue : {0}`).
- **[code]** Si la langue de contenu enregistrée n'est pas une langue du canal actif, le Dashboard la remplace par la langue par défaut du canal (`channel-switcher.tsx`). C'est pourquoi le contenu est déjà en français alors que l'interface est en anglais : l'une vient du canal, l'autre du réglage personnel.
- **[code]** Changer la langue de contenu recharge toutes les données (`user-settings.tsx`, `invalidateQueries`) ; changer la langue d'interface ne recharge rien. Les langues d'un canal se gèrent par « Manage Languages » dans le même sélecteur (`src/lib/components/layout/manage-languages-dialog.tsx`).

## Ce qui n'a pas été vérifié

- Rien n'a été vu à l'écran : rendu réel du français, plantage supposé avec la région « fr-BE », bref affichage anglais au chargement.
- Les options B et C et la surcharge d'une traduction native par un `.po` d'extension sont déduites du code, pas essayées.
- La couverture de `fr.json` côté serveur et la qualité des traductions françaises (justesse, ton) n'ont pas été évaluées.
- Le nombre de textes écrits en dur est un minimum, obtenu par recherche de motifs.
- Les versions 3.8.1 à 3.8.3 n'ont pas été lues ; seules les issues citées indiquent ce qu'elles corrigent.
