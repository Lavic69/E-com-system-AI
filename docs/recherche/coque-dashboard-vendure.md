# Ce que permet la coque du Dashboard Vendure 3.8 pour une administration à notre design

Recherche du 11 décembre 2026 pour le ticket [#17](https://github.com/Lavic69/E-com-system-AI/issues/17) de la carte [#16](https://github.com/Lavic69/E-com-system-AI/issues/16).

## Réponse courte

**Aucune limite bloquante pour « coque Vendure, pages à nous ».** Une extension peut ajouter autant de pages qu'on veut, les dessiner librement dans la zone de contenu, réorganiser tout le menu et changer les couleurs, les polices et les arrondis.

Trois limites pèsent sur la refonte :

1. **Une page native ne se remplace pas sur sa route.** Notre page vit sur une route parallèle, et la page native reste atteignable par les liens internes de Vendure. Pour la fiche de commande, les composants natifs (paiement, expédition, remboursement, changement d'état) ne sont pas publics : la refaire, c'est réécrire leur interface.
2. **Le cadre de la coque est fixe.** Barre latérale, sélecteur de canal, en-tête, menu du compte : on les recolore, on ne les recompose pas. Aller plus loin passe par du CSS qui cible la structure interne de Vendure.
3. **La prochaine version majeure reconstruit la coque.** Vendure a fusionné le 10 décembre 2026, sur sa branche `major`, le passage au « design system v3 » : barre latérale, barre du haut, palette de commandes, pages et listes sont refaits. Tout ce qui s'appuie sur la structure interne de la 3.8 sera à reprendre.

## Méthode et niveaux de preuve

- Paquets lus, en lecture seule : `@vendure/dashboard` 3.8.0, `@vendure-io/ui` 2.0.1, `@vendure-io/design-tokens` 2.0.0. Sauf mention contraire, les chemins `src/…` et `dist/…` sont ceux du paquet `@vendure/dashboard` dans `node_modules`.
- Documentation officielle de la version 3.8.0 (dépôt `vendurehq/vendure`, dossier `docs/`, consultée par Context7) et issues du dépôt amont.
- Le Dashboard n'a pas été lancé. Rien ici n'est vérifié à l'exécution.

Chaque constat porte une marque :

| Marque | Sens |
|---|---|
| **[code]** | Lu dans le code du paquet installé |
| **[doc]** | Affirmé par la documentation, pas recoupé dans le code |
| **[amont]** | Issue, discussion ou PR du dépôt `vendurehq/vendure` |
| **[à essayer]** | Déduit de la lecture, à confirmer sur écran avant de s'y fier |

## 1. Pages natives

### Remplacer une page native sur sa route : impossible

- **[code]** Quand une extension déclare une route dont le chemin existe déjà, la route est ignorée et la page native reste. En développement, la console affiche « Extension route … conflicts with an existing route and will not be registered ». Source : `src/lib/framework/page/use-extended-router.tsx`, fonctions `useExtendedRouter` et `warnRouteCollision`. Le test `use-extended-router.spec.tsx` (« route collisions ») fige ce comportement.
- **[amont]** L'issue [#5200](https://github.com/vendurehq/vendure/issues/5200) (fermée) a seulement ajouté l'avertissement. La demande de pouvoir remplacer une liste native, discussion [#4825](https://github.com/vendurehq/vendure/discussions/4825), est sans réponse.
- **[code]** Les routes natives sont générées à partir des fichiers de `src/app/routes/_authenticated/` (`src/app/routeTree.gen.ts`). Aucune option du plugin Vite ne permet d'en retirer une : `routesDirectory` et `generatedRouteTree` sont réservés au Dashboard (`dist/vite/vite-plugin-vendure-dashboard.d.ts`, option `tanstackRouterPluginOptions`).

### Route parallèle : possible, avec ce qu'on garde et ce qu'on perd

Une page à nous sur `/commandes` ou `/nos-commandes/$id` s'enregistre sans difficulté (`routes` de `defineDashboardExtension`, `src/lib/framework/extension-api/types/navigation.ts`, `DashboardRouteDefinition`). Le menu peut pointer vers elle à la place de la page native (voir section 2).

**Liste (commandes, produits, clients)**

- **[code]** Le composant `ListPage` est public (`src/lib/framework/page/list-page.tsx`, exporté par `src/lib/index.ts`). Il apporte la recherche, les filtres, le choix des colonnes, les vues enregistrées, la pagination, les actions en masse et les actions par ligne. La liste native des commandes n'est rien d'autre qu'un `ListPage` configuré (`src/app/routes/_authenticated/_orders/orders.tsx`).
- **[code]** Les réglages du membre sont rangés par identifiant de page : colonnes visibles, filtres et taille de page dans `settings.tableSettings[pageId]` (`list-page.tsx`), vues enregistrées par `pageId` et `blockId` (`src/lib/hooks/use-saved-views.ts`). Une page avec un autre `pageId` repart de zéro : les colonnes et les vues enregistrées sur la liste native ne suivent pas.
- **[à essayer]** Donner à notre page le même `pageId` que la native (`order-list`) devrait lui faire partager ces réglages et recevoir les extensions `dataTables` déjà déclarées pour cette page. Non essayé.
- **[code]** Les actions en masse natives des produits et des clients sont définies dans `src/app/routes/…/components/*-bulk-actions.tsx`, hors de l'export public. Sur une liste à nous, elles sont à réécrire. La liste native des commandes n'en a pas.
- **[code]** `ListPage` garde l'apparence du tableau Vendure. Une liste dessinée autrement (cartes, file de travail) se construit avec nos composants et `api.query`, ou avec les briques publiques `PaginatedListDataTable` et `DataTable` ; les filtres, colonnes et vues sont alors à refaire ou à abandonner.

**Fiche (commande, produit, client)**

- **[code]** La fiche de commande native est assemblée par `OrderDetailShared` et des composants rangés dans `src/app/routes/_authenticated/_orders/components/` : tableau des lignes, détails de paiement, dialogue d'expédition, dialogue de remboursement, contrôle de changement d'état, paiement manuel, historique. `src/lib/index.ts` n'exporte rien de `src/app/`. **Refaire la fiche de commande oblige à réécrire l'interface de ces opérations**, et leurs appels GraphQL côté navigateur. L'API ne change pas, mais ce n'est plus un simple habillage. Même constat pour la fiche produit (variantes, options) et la fiche client (adresses, groupes).
- **[code]** Briques publiques réutilisables dans une fiche à nous : `useDetailPage` et `DetailPage`, `CustomFieldsPageBlock` et `CustomFieldsForm` (les champs personnalisés sont donc conservés), `HistoryTimeline` et `HistoryTimelineWithGrouping`, `Money`, `OrderStateCell`, `OrderMoneyCell`, `CustomerCell`, `EntityAssets`, les sélecteurs (client, pays, zone, variante), `PermissionGuard`.
- **[code]** Les extensions d'autres plugins visent un `pageId` et un `blockId` natifs (`pageBlocks`, `actionBarItems`, `detailForms`). Elles n'apparaissent pas sur notre page, sauf si elle reprend ces identifiants.

**La page native reste atteignable**

- **[code]** Des liens internes pointent en dur vers les routes natives : le widget « dernières commandes » de la page d'accueil (`src/lib/framework/dashboard-widget/latest-orders-widget/index.tsx`, lien `/orders/${id}`), le tableau des commandes de la fiche client (`src/app/routes/_authenticated/_customers/components/customer-order-table.tsx`), les fils d'Ariane. Il n'existe pas de redirection configurable. Le membre peut donc retomber sur une page native au rendu Vendure.

### Rester sur la page native et l'habiller : possible, par blocs

- **[code]** `pageBlocks` insère un bloc avant, après ou à la place d'un bloc natif (`src/lib/framework/extension-api/types/layout.ts`, `DashboardPageBlockDefinition` et `PageBlockPosition`). `actionBarItems` fait de même pour les boutons d'action. `dataTables` change le rendu des cellules, ajoute des actions en masse, étend la requête de liste et fixe les colonnes visibles par défaut (`types/data-table.ts`). `detailForms` remplace un champ de formulaire (`types/detail-forms.ts`). `historyEntries` change le rendu d'une entrée d'historique.
- **[code]** Limites lues dans `PageLayout` (`src/lib/framework/layout-engine/page-layout.tsx`) : un bloc d'extension est toujours rendu dans une carte ou en pleine largeur, sans `className` ni mode sans cadre ; les blocs natifs ne se déplacent pas d'une colonne à l'autre ; la grille de la page (3 colonnes + 1) est fixe.
- **[code]** Le commentaire de `shouldRender` dit qu'il sert aussi à désactiver un bloc natif. Le code fait l'inverse : un bloc « replace » qui ne s'affiche pas laisse le bloc natif en place (`page-layout.tsx`, `replacementBlockExists`). Masquer un bloc natif n'a pas de voie propre établie.
- **[amont]** Pas de tri par défaut réglable sur les listes natives ([#5785](https://github.com/vendurehq/vendure/issues/5785), ouverte). Ajout de colonnes à un tableau natif signalé comme défaillant ([#4642](https://github.com/vendurehq/vendure/issues/4642), ouverte).

## 2. Navigation

- **[code]** `navSections` accepte bien une fonction `(config: NavMenuConfig) => NavMenuConfig` (`src/lib/framework/extension-api/extension-api-types.ts`, `DashboardExtension.navSections`, depuis la 3.6.0). Elle s'exécute après l'enregistrement de toutes les sections et routes de toutes les extensions (`define-dashboard-extension.ts`, `executeDashboardExtensionCallbacks`, phase 2). Une seule fonction, placée dans une seule extension, peut donc réorganiser les entrées natives et celles de nos sept extensions.
- **[code]** Le menu natif complet est décrit dans `src/lib/framework/defaults.ts` (`registerDefaults`) ; les identifiants sont exportés (`nav-menu-ids.ts`, `BUILT_IN_NAV_SECTION_IDS` et `BUILT_IN_NAV_ITEM_IDS`).

Ce que la fonction permet, d'après `NavMenuItem` et `NavMenuSection` (`nav-menu/nav-menu-extensions.ts`) :

| Besoin | Moyen |
|---|---|
| Renommer | changer `title` |
| Déplacer, regrouper | retirer l'entrée d'une section, la poser dans une autre ou dans une section créée |
| Réordonner | `order` (tri par ordre, puis par titre) |
| Masquer | retirer l'entrée, ou `isVisible`, ou les aides `setNavVisibility` et `keepOnlyNavEntries` (3.8.0) |
| Haut ou bas | `placement: 'top' \| 'bottom'` sur la section |
| Icône | `icon` (Lucide), affichée pour les entrées de premier niveau seulement |
| Repointer une entrée native vers notre page | garder l'entrée, changer son `url` |

**[doc]** Le guide « Navigation » de la 3.8.0 donne les exemples « retirer une entrée native » et « déplacer des entrées dans une nouvelle section » ([source](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/extending-the-dashboard/navigation/index.mdx)).

Limites :

- **Deux niveaux, pas plus.** Une entrée est soit un lien direct, soit une section qui contient des liens (`NavMenuConfig.sections`). **[code]**
- **Permissions.** `requiresPermission` demande l'une des permissions listées ; l'entrée est filtrée par `resolveNavMenu` (`nav-menu/resolve-nav-menu.ts`). Masquer n'est que de la présentation : la route reste ouverte par son URL. Une entrée recréée à la main doit recopier ses permissions. Une section sans entrée visible disparaît. **[code]**
- **Raccourcis.** Le menu répond à `G` puis une lettre. Sept lettres sont réservées aux entrées natives (`a` médias, `c` clients, `d` accueil, `m` promotions, `o` commandes, `p` produits, `s` réglages généraux), liées à l'identifiant de l'entrée (`BUILT_IN_NAVIGATION_SHORTCUTS`). Une entrée à nous ne peut pas les reprendre, sauf à conserver l'identifiant natif. Un conflit de raccourci lève une erreur en développement et désactive le raccourci en production (`validateNavigationShortcuts`, `executeDashboardExtensionCallbacks`). **[code]**
- **Entrées du bas.** Les sections `placement: 'bottom'` sont rendues dans un second groupe poussé en bas, sous un libellé « Administration » écrit en dur, non traduit et non modifiable (`src/lib/components/layout/nav-main.tsx`, `NavMain`). Sans section en bas, ce groupe disparaît. **[code]**
- **Une seule section ouverte à la fois** dans le groupe du haut (`handleTopSectionToggle`). **[code]**
- **Pas de compteur ni de pastille** sur une entrée : `NavMenuItem` n'a pas de champ pour cela. La PR amont [#5024](https://github.com/vendurehq/vendure/pull/5024) qui l'ajoutait a été fermée sans fusion. Un compteur « À traiter » dans le menu n'a donc pas de voie propre. **[code] [amont]**
- **Titres.** Les titres passent par le catalogue de traduction (`i18n.t(item.title)`). Nos extensions affichent déjà des titres français absents du catalogue ; le fonctionnement d'un titre natif renommé est **[à essayer]**.
- **Fil d'Ariane.** Son premier élément est déduit du menu (`generated-breadcrumbs.tsx`, `findSectionCrumb`) : renommer une section renomme aussi le fil. **[code]**

## 3. Coque

Structure lue dans `src/lib/components/layout/app-layout.tsx` (`AppLayout`) et `app-sidebar.tsx` (`AppSidebar`) :

```
Barre latérale (repliable en icônes, variante « inset », fixée dans le code)
  en-tête   : sélecteur de canal
  contenu   : menu
  pied      : menu du compte
Volet de contenu
  en-tête 48 px : bouton de repli, fil d'Ariane, éléments de barre d'outils
  zone de contenu : <div class="container mx-auto"> … notre page … </div>
```

| Élément | Par configuration | Par extension | Constat |
|---|---|---|---|
| Menu de la barre latérale | non | **oui** (`navSections`, `routes`) | Voir section 2 |
| Largeur et comportement de la barre latérale | non | non | 16 rem, 3 rem repliée, 18 rem sur mobile : constantes de `@vendure-io/ui` (`components/atoms/sidebar.tsx`). `collapsible="icon"` et `variant="inset"` écrits en dur |
| Sélecteur de canal | non | non | Toujours affiché en tête de barre (`channel-switcher.tsx`). Montre le code du canal et la langue de contenu. Pas d'emplacement pour un logo |
| Pied : menu du compte | non | non | Contenu fixe (`nav-user.tsx`) : profil, langue, thème clair/sombre/système, déconnexion, un lien « Explore Platform & Cloud » vers le site de Vendure, et la mention « Vendure v… » |
| Mention Vendure | non | non | Protégée par des règles `!important` ; le code la qualifie d'« exigence de licence » (`src/lib/components/shared/powered-by-vendure.tsx`). À ne pas masquer |
| En-tête : barre d'outils | non | **oui** (`toolbarItems`) | Ajout, placement avant ou après, ou remplacement de la cloche d'alertes et du badge de mode développeur (`types/toolbar.ts`) |
| En-tête : fil d'Ariane, bouton de repli | non | non | Le fil se nourrit du `breadcrumb` renvoyé par le `loader` de la route |
| Recherche globale | — | — | **Absente de la 3.8.0.** Ni champ ni palette de commandes dans la coque ; `Command` n'est qu'une brique de sélecteur. Une extension peut ajouter son propre bouton de recherche par `toolbarItems`. L'amont en ajoute une dans la prochaine majeure (PR [#6063](https://github.com/vendurehq/vendure/pull/6063)) |
| Page d'accueil `/` | non | **partiel** (`insights`) | La route `/` est la page « Insights » native ; la connexion y renvoie (`src/app/routes/login.tsx`). On peut y ajouter nos widgets et retirer les natifs (`types/insights.ts`), pas la remplacer |
| Page de connexion | non | **oui** (`login`) | Logo, contenu avant et après le formulaire (`types/login.ts`) |
| Fournisseurs React | non | **oui** (`customProviders`) | Autour de toute l'application (`'app'`) ou autour de la seule zone de contenu (`'layout'`) (`extension-api/custom-providers.ts`, depuis 3.7.0) |
| Titre de l'onglet, icône | non | non | Suffixe « • Vendure » en dur (`src/app/common/use-page-title.ts`) ; icône dans `index.html` du paquet |
| Mode clair imposé | non | non | Le réglage par défaut est « système » et le menu du compte propose le mode sombre (`src/lib/providers/theme-provider.tsx`, `user-settings.tsx`) |

Conséquences pour la carte :

- **Vue d'ensemble « À traiter ».** Elle ne peut pas prendre la route `/`. Deux voies : une page à nous sur une autre route, avec l'entrée de menu « accueil » repointée dessus (l'arrivée après connexion reste la page Insights), ou des widgets à nous dans la page Insights. **[code]**
- **Panneau de l'assistant.** La coque n'a pas d'emplacement pour un panneau latéral droit. Voie propre : un bouton en barre d'outils qui ouvre un panneau superposé (`Sheet` ou `Drawer`, publics). Un panneau ancré qui pousse le contenu demande du CSS sur la structure interne. **[code] [à essayer]**
- **Thème clair seulement.** Pas de réglage pour retirer le mode sombre. Contournements : donner à `theme.dark` les mêmes valeurs qu'à `theme.light`, ou forcer `setTheme('light')` depuis un fournisseur `'app'` (`useUserSettings` est public). **[à essayer]**

## 4. Thème

### Ce que l'option `theme` du plugin accepte

- **[code]** `theme.light` et `theme.dark` sont des dictionnaires libres `nom → valeur`. Chaque paire devient une variable CSS `--nom` sur `:root` (clair) ou `.dark` (sombre), fusionnée avec les valeurs par défaut. Source : `dist/vite/vite-plugin-theme.js`, `themeVariablesPlugin`. Le thème actuel du projet passe par ce chemin (`apps/dashboard/vite.config.mts`, clé `theme.light`).
- **[code]** `theme.additionalStylesheets`, présent dans la 3.8.0, importe nos feuilles CSS dans la feuille principale, après les variables du thème. Elles passent par Tailwind : `@theme`, `@utility`, `@apply`, `@font-face` y sont utilisables (`dist/vite/vite-plugin-theme.d.ts`, `DashboardThemeOptions` ; `src/app/styles.css`, import `virtual:vendure-user-styles`).

### Variables disponibles

**[code]** Liste complète dans `@vendure-io/design-tokens`, `dist/tokens/semantic.js` (`lightTheme`), complétée par `vite-plugin-theme.js` (`dashboardLightExtensions`) :

- **Surfaces :** `background` (fond de la fenêtre), `surface` (volet de contenu), `surface-raised`, `overlay`, `inset`, `scrim`, `card`, `popover`.
- **Texte et actions :** `foreground`, `primary`, `secondary`, `muted`, `accent`, `brand`, chacune avec sa variante `-foreground`.
- **États :** `destructive`, `success`, `warning`, `info`, chacune avec `-foreground`, `-subtle`, `-subtle-foreground`, `-border` ; `neutral-subtle`, `neutral-border`.
- **Traits :** `border`, `input`, `control-border`, `ring`.
- **Barre latérale :** `sidebar`, `sidebar-foreground`, `sidebar-primary`, `sidebar-accent`, `sidebar-border`, `sidebar-ring` et leurs `-foreground`.
- **Graphiques :** `chart-1` à `chart-5`. **Code :** `code-*`.
- **Polices :** `font-sans`, `font-heading`, `font-body`, `font-mono`.

**[doc]** Le guide « Theming » de la 3.8.0 ne liste qu'une partie de ces variables, et pour la typographie seulement `--font-sans` et `--font-mono` ([source](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/extending-the-dashboard/theming/index.mdx)).

### Arrondis : pas par `theme`, seulement par feuille additionnelle

- **[code]** Les arrondis ne viennent pas d'une variable. `generateThemeInlineBlock` écrit l'échelle de `@vendure-io/design-tokens` (`dist/tokens/radii.js`) en valeurs fixes dans un bloc `@theme inline` : `sm` 0,125 rem, `md` 0,25 rem, `lg` 0,375 rem, `xl` 0,5 rem, `2xl` 0,75 rem, `3xl` 1 rem, `4xl` 1,5 rem.
- **[doc] [amont]** Le guide annonce `--radius` comme « rayon de base ». L'issue [#4865](https://github.com/vendurehq/vendure/issues/4865) (ouverte) établit que cette variable n'a aucun effet, parce que `@theme inline` fige les valeurs dans les classes. Le code installé confirme le mécanisme ; `lightTheme` ne contient d'ailleurs aucune clé `radius`.
- **[code]** Les cartes et le volet de contenu utilisent `rounded-xl`, soit 8 px (`@vendure-io/ui`, `components/atoms/card.tsx` et `sidebar.tsx`). Les boutons et champs utilisent surtout `rounded-md`, soit 4 px.
- **[à essayer]** Des cartes très arrondies demandent de redéfinir l'échelle dans une feuille additionnelle, par exemple `@theme { --radius-xl: 1.5rem; }`. L'issue #4865 décrit un contournement du même ordre. Effet de bord : tout ce qui utilise la même classe change avec les cartes, volet de contenu compris. Viser les cartes seules demande une règle sur `[data-slot="card"]`, attribut interne.

### Ombres

- **[code]** Même mécanique que les arrondis : échelle fixe (`dist/tokens/shadows.js`), non réglable par `theme`. Le design de Vendure est volontairement plat : cartes et volet portent une bordure, pas d'ombre (commentaires de `@vendure-io/ui`, `molecules/app-shell.tsx` et `atoms/sidebar.tsx`). Des cartes ombrées demandent une règle CSS sur `[data-slot="card"]`. **[à essayer]**

### Police à nous (Urbanist)

- **[code]** Le Dashboard charge Inter, Public Sans et Geist Mono, auto-hébergées (`@vendure-io/design-tokens`, `src/css/fonts.css`, importée par `src/app/styles.css`). Rien n'est prévu pour charger une autre police : il faut une feuille additionnelle avec un `@font-face` ou l'import d'un paquet de police. Le paquet `@fontsource-variable/urbanist` existe sur npm (5.3.1, licence OFL-1.1) ; il sert les fichiers depuis notre build, sans appel à un service tiers.
- **[code]** `font-sans`, `font-heading`, `font-body` et `font-mono` sont réglables par `theme.light`. Le corps de page les suit (`styles.css` : `body { font-family: var(--font-body) }`), les classes `font-*` aussi.
- **[code]** **Exception à connaître :** les classes `text-style-*` portent la famille de police en valeur fixe, pas en variable (`vite-plugin-theme.js`, `generateTextStyleUtilities` ; `dist/tokens/typography.js`, `textStyles`). Le titre de page (`PageTitle`), les titres de carte, les titres de dialogue et de panneau restent donc en Public Sans après un changement de `font-heading`.
- **[à essayer]** Pour passer ces titres en Urbanist : redéfinir les utilitaires `text-style-page-title`, `text-style-section-title`, `text-style-card-title` et `text-style-body` dans la feuille additionnelle. Dans nos pages, le plus sûr est de ne pas dépendre de ces classes.

### Tailwind 4 dans nos extensions

- **[code]** Le plugin ajoute une directive `@source` pour le dossier de chaque extension active : les classes Tailwind écrites dans nos fichiers sont générées (`dist/vite/vite-plugin-tailwind-source.js`, `dashboardTailwindSourcePlugin` ; `utils/get-dashboard-paths.js`). Les classes de couleur du thème (`bg-card`, `text-muted-foreground`, `border-border`…) et les valeurs arbitraires y sont utilisables.
- **[code]** Nos extensions importent déjà des fichiers CSS simples depuis leurs composants (`apps/dashboard/src/extensions/*/…css`). Ces fichiers sont chargés par Vite mais hors de la feuille principale : pour y utiliser `@apply` ou `@theme`, il faut passer par `additionalStylesheets`.
- **[code]** Un jeton à nous (couleur, rayon, espacement) se déclare une fois dans une feuille additionnelle avec `@theme` et devient disponible comme classe dans toutes les extensions. C'est la voie pour remplacer les feuilles de style par extension.

### Transparence et dégradé

- **[code]** Les couleurs du thème sont des valeurs CSS brutes : une valeur avec transparence est acceptée (`card: 'oklch(1 0 0 / 0.6)'`). Les valeurs par défaut en utilisent déjà (`muted`, `accent`, `secondary` sont des mélanges transparents).
- **[code]** Un dégradé ne passe pas par une variable de couleur : `background` alimente `background-color`, qui n'accepte pas d'image. Le dégradé se pose par une règle `body { background-image: … }` en feuille additionnelle.
- **[code]** Pour que le dégradé se voie, trois couches doivent devenir transparentes ou translucides : l'enveloppe et la barre latérale (`sidebar`), le volet de contenu (`surface`), les cartes (`card`) (`@vendure-io/ui`, `atoms/sidebar.tsx`, `SidebarProvider`, `Sidebar`, `SidebarInset`).
- **[code]** Pièges repérés à la lecture : sur mobile, la barre latérale est un panneau superposé qui prend la même couleur `sidebar` ; transparente, elle deviendrait illisible. Plusieurs éléments utilisent `bg-background` comme fond opaque (bouton du sélecteur de canal, raccourcis clavier) et feraient des aplats sur le dégradé. `popover` et `overlay` doivent rester opaques.
- **[code]** Le flou d'arrière-plan n'existe nulle part sur les surfaces. Il demande des règles sur `[data-slot="card"]` et `[data-slot="sidebar-inset"]`, attributs internes.
- **Bilan :** surfaces translucides sur dégradé, **possible avec contournement**, entièrement **[à essayer]** sur écran, aux quatre tailles, avant d'en faire une direction. Dans nos pages, l'effet est libre et sans risque ; c'est dans la coque et les pages natives qu'il repose sur du CSS fragile.

## 5. Pages à nous

- **[code]** Une page peut se passer de `Page`, `PageLayout` et `PageBlock`. Le composant d'une route est rendu tel quel dans la zone de contenu (`use-extended-router.tsx` : `component: () => config.component(newRoute)`). `Page` n'apporte que la marge, l'en-tête de page, le formulaire et les emplacements d'extension. **[doc]** La documentation recommande d'envelopper toutes les pages dans `Page` ; c'est une convention, pas une contrainte du code.
- **[code]** La zone disponible : tout le volet sous l'en-tête de 48 px, sans marge imposée. Seule contrainte, l'enveloppe `<div class="container mx-auto">` de `AppLayout`, qui plafonne la largeur par paliers et centre le contenu. **[à essayer]** Aux quatre tailles de vérification de la carte, ce plafond ne devrait pas se voir. D'après les paliers de Tailwind et la largeur de la barre latérale, il apparaîtrait entre 640 et 767 px de large, puis au-delà d'environ 1800 px.
- **[code]** Le défilement appartient à la zone de contenu (`AppShellMain`, `overflow-auto`). Une page à hauteur fixe avec ses propres zones défilantes (éditeur avec aperçu) doit se caler sur cette hauteur. **[à essayer]**
- **[code]** Sans `Page`, on perd : le titre de page standard, la barre d'actions et son comportement mobile, la confirmation avant de quitter un formulaire modifié, et la possibilité pour d'autres extensions d'insérer des blocs. Le fil d'Ariane et le titre d'onglet restent fournis par le `loader` de la route.

Composants publics à réutiliser (tous exportés par `src/lib/index.ts`, donc importables depuis `@vendure/dashboard`) :

- **Briques d'interface** (`src/lib/components/ui/`, 81 modules, relais de `@vendure-io/ui`) : `Button`, `Card`, `Badge`, `StatusBadge`, `StatCard`, `Dialog`, `Sheet`, `Drawer`, `Tabs`, `Table`, `Input`, `Select`, `Combobox`, `Popover`, `Tooltip`, `Empty`, `Skeleton`, `PageHeader`, `DescriptionList`, vues d'état, etc.
- **Données :** `api`, `useDetailPage`, `usePaginatedList`, `PaginatedListDataTable`, `DataTable`, `ListPage`, `DetailPage`.
- **Contexte :** `usePermissions`, `PermissionGuard`, `useChannel`, `useAuth`, `useLocalFormat`, `useUserSettings`, `useServerConfig`.
- **Métier :** `Money`, `DateTime`, `CustomFieldsForm`, `HistoryTimeline`, `EntityAssets`, `AssetGallery`, `RichTextEditor`, sélecteurs.

À ne pas faire : importer depuis `@/vdb/…`, depuis `src/app/…` ou directement depuis `@vendure-io/ui`. Ce sont des chemins internes.

**[code]** L'export public est large parce qu'il est généré à partir de tout `src/lib` (`src/lib/index.ts`, « auto-generated »). Il contient aussi des pièces de la coque (`AppLayout`, `AppSidebar`, `NavMain`). Les importer pour les recomposer reviendrait à dépendre de l'intérieur de Vendure.

## 6. Limites et risques

### Ce qui casse à une montée de version

- **[amont]** La PR [#6309](https://github.com/vendurehq/vendure/pull/6309) « adopt design system v3 », fusionnée le 10 décembre 2026 sur la branche `major`, reconstruit « les pages, les listes, les formulaires, la barre latérale, la barre du haut et la palette de commandes » sur `@vendure-io/ui` 3 et `@vendure-io/design-tokens` 3, et prépare Vendure 4.0. Elle regroupe 202 PR, dont : recherche déplacée en tête de barre latérale ([#6063](https://github.com/vendurehq/vendure/pull/6063)), titres de section devenus des liens ([#6062](https://github.com/vendurehq/vendure/pull/6062)), nouvel ordre des sections ([#6066](https://github.com/vendurehq/vendure/pull/6066)), nouvelles ombres et jetons de mouvement ([#5825](https://github.com/vendurehq/vendure/pull/5825)), nouvelle échelle typographique ([#5864](https://github.com/vendurehq/vendure/pull/5864)).
- Par ordre de fragilité, du plus fragile au plus stable :
  1. **CSS qui cible l'intérieur** (`[data-slot=…]`, classes de Vendure, ordre des éléments) : aucune garantie, à reprendre à chaque version.
  2. **Redéfinition de jetons** (`--radius-*`, `text-style-*`, noms de variables de surface) : les noms et l'échelle viennent de `@vendure-io/design-tokens`, qui change de version majeure.
  3. **Identifiants natifs** (`pageId`, `blockId`, identifiants et ordre des entrées de menu) : stables en 3.x d'après les exports, mais l'ordre des sections change déjà dans la prochaine majeure.
  4. **Composants publics de `@vendure/dashboard`** : leur apparence et parfois leurs propriétés changeront avec le design system v3.
  5. **API d'extension** (`routes`, `navSections`, `toolbarItems`, `customProviders`, `theme`) : la partie la plus stable ; c'est le contrat documenté.
- **[code]** `PageLayoutProps` et `FullWidthPageBlock` portent la mention « Developer Preview » (`page-layout.tsx`).
- **Nos pages qui n'utilisent que nos composants et les variables de couleur sont les moins exposées.** Plus une page réutilise de composants Vendure, plus elle suivra leur nouveau dessin.

### Points connus dans les issues amont

| Sujet | Référence | État |
|---|---|---|
| Route d'extension ignorée si elle double une route native | [#5200](https://github.com/vendurehq/vendure/issues/5200) | fermée : avertissement ajouté, pas de remplacement |
| Demande de listes natives remplaçables | [discussion #4825](https://github.com/vendurehq/vendure/discussions/4825) | sans réponse |
| `--radius` sans effet | [#4865](https://github.com/vendurehq/vendure/issues/4865) | ouverte |
| Pas de tri par défaut sur les listes natives | [#5785](https://github.com/vendurehq/vendure/issues/5785) | ouverte |
| Colonnes ajoutées à un tableau natif non affichées | [#4642](https://github.com/vendurehq/vendure/issues/4642) | ouverte |
| Rendu de cellule d'extension ignoré quand le cœur en fournit un | [#5201](https://github.com/vendurehq/vendure/issues/5201) | fermée |
| Requête de la fiche de commande non extensible | [#5159](https://github.com/vendurehq/vendure/issues/5159) | fermée |
| Personnalisation de marque (titre, icône, mentions Vendure) | [#4050](https://github.com/vendurehq/vendure/issues/4050) | fermée ; dans le code 3.8.0, titre d'onglet et mention restent en dur |
| Pastille sur une entrée de menu | [PR #5024](https://github.com/vendurehq/vendure/pull/5024) | fermée sans fusion |

Pour les issues fermées, la présence du correctif dans la 3.8.0 n'a pas été vérifiée une par une.

### Ce qui obligerait à sortir de la coque

- Remplacer une page native **sur sa propre route**, ou empêcher d'y accéder.
- Une autre structure de navigation : barre horizontale en haut, barre d'icônes à deux niveaux, menu à trois niveaux, barre d'onglets en bas sur mobile.
- Retirer ou déplacer le sélecteur de canal, le menu du compte, le lien vers l'offre Vendure ou la mention Vendure.
- Une page d'accueil à nous sur `/`.
- Un panneau d'assistant ancré, présent sur toutes les pages, qui partage la largeur avec le contenu.
- Garantir que le membre ne voit jamais un écran au rendu Vendure.

### Licence

- **[code]** `@vendure/core` est sous GPL-3.0-or-later (`package.json`). `@vendure-io/ui` et `@vendure-io/design-tokens` sont sous double licence GPLv3 ou licence commerciale Vendure (`LICENSE.md` de chaque paquet). La mention Vendure du menu du compte et de la page de connexion est présentée dans le code comme une exigence de licence. Ce point relève d'un avis juridique, pas de cette recherche ; il interdit en pratique de traiter la mention comme un simple détail de style.

## Conclusion

### Possible proprement

Par configuration ou par l'API d'extension documentée.

- Ajouter des pages à nous sur leurs propres routes, avec permissions, chargement de données et fil d'Ariane.
- Dessiner ces pages librement, sans `Page` ni `PageBlock`, sur toute la zone de contenu.
- Utiliser Tailwind 4 et les couleurs du thème dans nos extensions ; déclarer nos jetons une fois pour toutes dans une feuille additionnelle.
- Réorganiser tout le menu : renommer, déplacer, regrouper, réordonner, masquer, placer en haut ou en bas, repointer une entrée native vers notre page.
- Changer toutes les couleurs de la coque et des pages natives, y compris des couleurs translucides.
- Changer la police du corps de texte et charger une police à nous, auto-hébergée.
- Ajouter des éléments dans la barre d'outils de l'en-tête et remplacer la cloche d'alertes.
- Ajouter, remplacer ou compléter des blocs, des boutons d'action, des cellules de tableau et des champs sur les pages natives.
- Personnaliser la page de connexion (logo, contenu autour du formulaire).
- Composer la page Insights avec nos widgets et retirer les widgets natifs.
- Réutiliser les composants publics, dont `ListPage` avec ses filtres, colonnes et vues enregistrées.

### Possible avec contournement

Fonctionne ou devrait fonctionner, au prix d'un écart : route parallèle, CSS sur la structure interne, ou réécriture.

- **Page native refaite à notre design** : sur une route parallèle, avec le menu repointé. La page native reste atteignable par des liens internes. Les réglages enregistrés du membre ne suivent pas, sauf à reprendre le `pageId` natif (à essayer).
- **Fiche de commande, de produit ou de client refaite** : réécriture de l'interface des opérations natives, dont les composants ne sont pas publics.
- **Cartes très arrondies** : redéfinition de l'échelle des rayons en feuille additionnelle ; touche tout ce qui partage la même classe.
- **Titres en Urbanist dans la coque et les pages natives** : redéfinition des utilitaires `text-style-*`.
- **Ombres sur les cartes, flou d'arrière-plan** : règles CSS sur des attributs internes.
- **Surfaces translucides sur dégradé dans la coque** : dégradé en feuille additionnelle, plusieurs couches à rendre translucides, pièges sur mobile et sur les fonds opaques.
- **Thème clair seulement** : valeurs sombres alignées sur les claires, ou thème forcé par un fournisseur.
- **Vue d'ensemble comme page d'accueil** : page sur une autre route et entrée de menu repointée ; l'arrivée après connexion reste la page Insights, sauf redirection maison.
- **Panneau de l'assistant** : panneau superposé ouvert depuis la barre d'outils. Ancré, il demande du CSS sur la structure interne.
- **Compteur dans le menu** : pas de champ prévu ; à défaut, compteur dans la barre d'outils ou dans la page.
- **Largeur de contenu au-delà du plafond `container`**, masquage d'un bloc natif : CSS sur la structure interne.

### Impossible

Sans modifier le paquet ou sortir de la coque.

- Remplacer une page native sur sa route, la retirer ou la rediriger par configuration.
- Recomposer la coque : autre type de navigation, barre latérale d'une autre nature, menu à plus de deux niveaux.
- Retirer ou remplacer le sélecteur de canal et le menu du compte ; y ajouter un logo ou nos propres entrées.
- Retirer le lien vers l'offre Vendure et la mention « Vendure v… ».
- Changer le libellé « Administration » du groupe du bas, le titre d'onglet « • Vendure » et l'icône par configuration.
- Remplacer la page d'accueil `/`.
- Régler les arrondis ou les ombres par l'option `theme`.
- Réutiliser les composants natifs de la fiche de commande (ils ne sont pas exportés).
- Garantir la tenue du design à la prochaine version majeure sans reprise.

## Ce qui n'a pas été établi

- Tout le rendu réel : aucun constat n'a été vérifié dans un navigateur. Les points marqués **[à essayer]** sont des déductions.
- Le comportement exact de Tailwind 4 quand une feuille additionnelle redéfinit un jeton déjà déclaré dans `@theme inline` (rayons) ou un utilitaire `@utility` existant (`text-style-*`). L'issue #4865 décrit un contournement voisin ; il n'a pas été essayé ici.
- L'effet d'un `pageId` natif repris par une page à nous (partage des colonnes et vues enregistrées).
- Ce qui se passe si une extension déclare une route `/` : le contrôle de collision ne semble pas couvrir ce cas, et le résultat n'a pas été essayé.
- La présence, dans la 3.8.0, des correctifs des issues amont fermées.
- La date de sortie de Vendure 4.0 et le chemin de migration des extensions.
- La portée juridique de la mention Vendure et de la double licence des paquets d'interface.
- La documentation en ligne sur docs.vendure.io n'a pas été lue page par page : les extraits viennent des sources de la documentation au tag `v3.8.0`.

## Sources

Code installé (lecture seule) :

- `@vendure/dashboard` 3.8.0 : `src/lib/index.ts` ; `src/lib/framework/extension-api/` (`extension-api-types.ts`, `define-dashboard-extension.ts`, `custom-providers.ts`, `types/*.ts`, `logic/navigation.ts`) ; `src/lib/framework/nav-menu/` ; `src/lib/framework/defaults.ts` ; `src/lib/framework/layout-engine/page-layout.tsx` et `layout-extensions.ts` ; `src/lib/framework/page/` (`use-extended-router.tsx` et son test, `list-page.tsx`, `page-api.ts`) ; `src/lib/components/layout/` ; `src/lib/components/shared/powered-by-vendure.tsx` ; `src/lib/providers/theme-provider.tsx` ; `src/lib/hooks/use-saved-views.ts` ; `src/app/main.tsx`, `app-providers.tsx`, `styles.css`, `routeTree.gen.ts`, `routes/_authenticated/` ; `dist/vite/vite-plugin-theme.js`, `vite-plugin-tailwind-source.js`, `vite-plugin-vendure-dashboard.d.ts`, `vite-plugin-ui-config.d.ts`.
- `@vendure-io/ui` 2.0.1 : `src/components/molecules/app-shell.tsx`, `page-header.tsx` ; `src/components/atoms/sidebar.tsx`, `card.tsx`.
- `@vendure-io/design-tokens` 2.0.0 : `dist/tokens/semantic.js`, `radii.js`, `shadows.js`, `typography.js` ; `src/css/fonts.css`.
- Projet : `apps/dashboard/vite.config.mts`, `apps/dashboard/src/extensions/`, `docs/livraisons/S01/VENDURE.md`.

Documentation officielle (tag `v3.8.0`) :

- [Guide « Theming »](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/extending-the-dashboard/theming/index.mdx)
- [Guide « Navigation »](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/guides/extending-the-dashboard/navigation/index.mdx)
- [Référence `vendureDashboardPlugin`](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/dashboard/vite-plugin/vendure-dashboard-plugin.mdx)
- [Référence de l'API de navigation](https://github.com/vendurehq/vendure/blob/v3.8.0/docs/docs/reference/dashboard/extensions-api/navigation.mdx)

Dépôt amont : issues, discussion et PR citées dans le texte.
