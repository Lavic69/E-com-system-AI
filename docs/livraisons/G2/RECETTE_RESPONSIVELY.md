# Recette Responsively G2 : en attente

**Validation UI en attente.** Cette intégration a tourné sans accès graphique : Responsively App n'a pas été utilisé. Les 37 captures de `preuves/ui/` viennent d'un Chromium isolé piloté par `infra/tests/g2/browser.mjs`. Elles montrent le parcours réel, mais ne remplacent pas cette recette.

## Ouvrir la démonstration

```sh
npm run test:g2     # prépare la base vérifiée
npm run demo:g2     # API 4101, administration 5101, storefront 3101, PostgreSQL 5541
```

Les identifiants de l'administration sont dans `.data/v2-g2-a/session.json`. Pour repartir de la base vérifiée, supprimer `.data/v2-g2-a/postgres` et vider `.data/v2-g2-a/media` avant de relancer.

## Dimensions

1440×900, 1024×768, 390×844, 360×800.

## Écrans et états à vérifier

| Écran | Adresse | États |
|---|---|---|
| Produit publié | `http://127.0.0.1:3101/belgique/fr/produits/import-g2-main`, `…/etats-unis/en/produits/import-g2-main` | Prix du marché, stock, bouton « Ajouter au panier », cible de 44 px |
| Commande | `/<marché>/<langue>/commande` | Panier rempli, panier vide, formulaire de livraison, champ manquant, pays hors marché (message, saisie conservée) |
| Paiement | `/<marché>/<langue>/commande/paiement` | Total réservé et heure d'échéance, paiement refusé, paiement en attente (issue « Paiement en attente de confirmation », puis « Actualiser »), « Modifier la commande » |
| Confirmation | `/<marché>/<langue>/commande/confirmation/<code>` | Commande confirmée, numéro lisible, total payé dans la devise du marché |
| Paiements | `http://127.0.0.1:5101/dashboard/checkout-payments` | Filtre « Payées », détail d'une commande passée depuis le storefront, trois états (commande, paiement, confirmation), mention du prestataire simulé |
| Ventes | `…/dashboard/measurement/sales` | Marché Belgique puis États-Unis, une seule devise par marché, aucune mention « Données de remplacement » |
| Tunnel | `…/dashboard/measurement/funnel` | Sessions, vues produit, ajouts, débuts de commande, commandes |
| Publication | `…/dashboard/publication` | Version en ligne après le retour arrière, historique |

Points d'attention relevés sur les captures : les quatre sections ajoutées (« Boutique et contenu », « Activité », « Mesure », « Environnement local ») précèdent les sections natives, dont les libellés restent en anglais (« Sales », « Orders ») ; l'image du produit de recette est un carré blanc d'un pixel agrandi.

Les recettes Responsively propres aux lots restent celles de leurs livraisons (S20, S21, S22) : G2 ne les remplace pas.
