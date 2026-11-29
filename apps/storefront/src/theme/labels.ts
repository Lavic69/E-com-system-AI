const labels = {
  fr: { inStock: 'En stock', lowStock: 'Stock faible', outOfStock: 'Rupture de stock', from: 'À partir de',
    unavailable: 'Ce produit n’est pas disponible à la vente sur ce marché.', removed: 'Ce produit a été retiré du catalogue.',
    mediaMissing: 'Image indisponible.', footer: 'Boutique' },
  en: { inStock: 'In stock', lowStock: 'Low stock', outOfStock: 'Out of stock', from: 'From',
    unavailable: 'This product is not available for sale in this market.', removed: 'This product has been removed from the catalogue.',
    mediaMissing: 'Image unavailable.', footer: 'Shop' },
};
export type Labels = typeof labels.fr;
export const labelsFor = (language: string): Labels => language.startsWith('fr') ? labels.fr : labels.en;
