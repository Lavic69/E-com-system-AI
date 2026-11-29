const labels = {
  fr: { inStock: 'En stock', lowStock: 'Stock faible', outOfStock: 'Rupture de stock', from: 'À partir de',
    unavailable: 'Ce produit n’est pas disponible à la vente sur ce marché.', removed: 'Ce produit a été retiré du catalogue.',
    mediaMissing: 'Image indisponible.', mediaUntranslated: 'Image sans texte alternatif dans cette langue.', footer: 'Boutique',
    navigation: 'Navigation principale', cartPreview: 'Achat désactivé dans l’aperçu privé.', blog: 'Journal',
    cartPending: 'Commande en ligne bientôt disponible.', home: 'Accueil de la boutique', languages: 'Langues', pages: 'Pages', index: 'Boutique', addToCart: 'Ajouter au panier' },
  en: { inStock: 'In stock', lowStock: 'Low stock', outOfStock: 'Out of stock', from: 'From',
    unavailable: 'This product is not available for sale in this market.', removed: 'This product has been removed from the catalogue.',
    mediaMissing: 'Image unavailable.', mediaUntranslated: 'Image without alternative text in this language.', footer: 'Shop',
    navigation: 'Main navigation', cartPreview: 'Purchase disabled in the private preview.', blog: 'Journal',
    cartPending: 'Online ordering coming soon.', home: 'Shop home', languages: 'Languages', pages: 'Pages', index: 'Shop', addToCart: 'Add to cart' },
};
export type Labels = typeof labels.fr;
export const labelsFor = (language: string): Labels => language.startsWith('fr') ? labels.fr : labels.en;
