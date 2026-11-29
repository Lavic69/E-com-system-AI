// Registre des métriques S22. Une définition modifiée change de version ; l'ancienne reste lisible
// dans l'historique Git et les lectures portent toujours la version qui les a produites.

export interface MetricDefinition {
  id: string;
  version: number;
  // Date d'entrée en vigueur de cette version (jour UTC). Une nouvelle version porte sa propre date.
  effectiveFrom: string;
  label: string;
  source: 'navigation' | 'commerce';
  trigger: string;
  population: string;
  unit: 'session' | 'order' | 'minor';
  market: string;
  currency: string;
  period: string;
  denominator: string | null;
  delay: string;
  limits: string[];
}

// Version 1 des huit premières définitions, livrée par S22a.
const V1 = '2026-11-29';
const market = 'Canal Vendure résolu par le serveur ; jamais lu dans la charge du client.';
const day = 'Jour UTC, bornes incluses, 92 jours au plus par lecture.';
const navigationDay = `${day} Le jour est celui de la réception par le serveur.`;
const commerceDay = `${day} Le jour est celui de orderPlacedAt de la commande Vendure.`;
const navigationLimits = [
  'Identifiant de session fourni par le navigateur : une personne peut compter pour plusieurs sessions.',
  'Aucun lien entre une session et une commande ; aucune attribution.',
  'Sans signal de vie du site de vente, un silence prolongé est signalé comme retard.',
  'Un appelant public peut émettre de faux événements ; ils ne touchent que ces compteurs.',
];
const commerceLimits = [
  'Remboursements, annulations, coûts, commissions et marge non pris en compte.',
  'Tant que S20 n’est pas livré, les événements viennent d’un émetteur de remplacement, signalé par fixture.',
];

export const METRICS: MetricDefinition[] = [
  {
    id: 'funnel.sessions',
    version: 1,
    effectiveFrom: V1,
    label: 'Sessions observées',
    source: 'navigation',
    trigger: 'Tout événement nav.* accepté (page_view, product_view, cart_add, checkout_start).',
    population: 'Sessions distinctes par jour et par marché.',
    unit: 'session',
    market,
    currency: 'Sans objet.',
    period: navigationDay,
    denominator: null,
    delay: 'Retard signalé après 60 minutes sans réception.',
    limits: navigationLimits,
  },
  {
    id: 'funnel.product_views',
    version: 1,
    effectiveFrom: V1,
    label: 'Sessions avec vue produit',
    source: 'navigation',
    trigger: 'Événement product_view accepté.',
    population: 'Sessions distinctes par jour et par marché.',
    unit: 'session',
    market,
    currency: 'Sans objet.',
    period: navigationDay,
    denominator: 'funnel.sessions',
    delay: 'Retard signalé après 60 minutes sans réception.',
    limits: navigationLimits,
  },
  {
    id: 'funnel.cart_adds',
    version: 1,
    effectiveFrom: V1,
    label: 'Sessions avec ajout au panier',
    source: 'navigation',
    trigger: 'Événement cart_add accepté.',
    population: 'Sessions distinctes par jour et par marché.',
    unit: 'session',
    market,
    currency: 'Sans objet.',
    period: navigationDay,
    denominator: 'funnel.sessions',
    delay: 'Retard signalé après 60 minutes sans réception.',
    limits: navigationLimits,
  },
  {
    id: 'funnel.checkout_starts',
    version: 1,
    effectiveFrom: V1,
    label: 'Sessions avec début de commande',
    source: 'navigation',
    trigger: 'Événement checkout_start accepté.',
    population: 'Sessions distinctes par jour et par marché.',
    unit: 'session',
    market,
    currency: 'Sans objet.',
    period: navigationDay,
    denominator: 'funnel.sessions',
    delay: 'Retard signalé après 60 minutes sans réception.',
    limits: navigationLimits,
  },
  {
    id: 'sales.orders_placed',
    version: 1,
    effectiveFrom: V1,
    label: 'Commandes passées',
    source: 'commerce',
    trigger: 'commerce.order.placed ou commerce.payment.observed d’une source enregistrée, confirmé par Vendure.',
    population: 'Commandes Vendure dont orderPlacedAt est renseigné, rattachées au canal du marché.',
    unit: 'order',
    market,
    currency: 'Devise de la commande ; une ligne par devise.',
    period: commerceDay,
    denominator: 'funnel.sessions pour le taux de commande, unités différentes.',
    delay: 'Retard signalé après 5 minutes sans vidage complet du journal de sortie.',
    limits: commerceLimits,
  },
  {
    id: 'sales.placed_amount',
    version: 1,
    effectiveFrom: V1,
    label: 'Montant commandé',
    source: 'commerce',
    trigger: 'Même déclencheur que sales.orders_placed.',
    population: 'Somme de totalWithTax des commandes passées, en unités mineures.',
    unit: 'minor',
    market,
    currency: 'Jamais additionné entre devises.',
    period: commerceDay,
    denominator: null,
    delay: 'Retard signalé après 5 minutes sans vidage complet du journal de sortie.',
    limits: ['Un montant commandé n’est pas un encaissement.', ...commerceLimits],
  },
  {
    id: 'sales.settled_amount',
    version: 1,
    effectiveFrom: V1,
    label: 'Encaissements bruts',
    source: 'commerce',
    trigger: 'commerce.payment.observed d’une source enregistrée, paiement Vendure à l’état Settled.',
    population: 'Somme des paiements réglés des commandes passées le jour considéré, en unités mineures.',
    unit: 'minor',
    market,
    currency: 'Jamais additionné entre devises.',
    period: `${commerceDay} Un règlement tardif augmente le jour de la commande.`,
    denominator: null,
    delay: 'Retard signalé après 5 minutes sans vidage complet du journal de sortie.',
    limits: ['Avant remboursements : ce montant n’est ni un revenu net ni une marge.', ...commerceLimits],
  },
  {
    id: 'sales.authorized_pending_amount',
    version: 1,
    effectiveFrom: V1,
    label: 'Autorisé en attente de règlement',
    source: 'commerce',
    trigger: 'commerce.payment.observed d’une source enregistrée, paiement Vendure à l’état Authorized.',
    population: 'Somme des paiements autorisés et pas encore réglés des commandes passées le jour considéré, en unités mineures.',
    unit: 'minor',
    market,
    currency: 'Jamais additionné entre devises.',
    period: commerceDay,
    denominator: null,
    delay: 'Retard signalé après 5 minutes sans vidage complet du journal de sortie.',
    limits: ['Une autorisation n’est pas un encaissement ; elle peut expirer ou être annulée.', ...commerceLimits],
  },
  {
    id: 'sales.orders_settled',
    version: 1,
    effectiveFrom: V1,
    label: 'Commandes entièrement réglées',
    source: 'commerce',
    trigger: 'Même déclencheur que sales.settled_amount.',
    population: 'Commandes passées dont les paiements réglés couvrent le total.',
    unit: 'order',
    market,
    currency: 'Devise de la commande ; une ligne par devise.',
    period: commerceDay,
    denominator: 'sales.orders_placed',
    delay: 'Retard signalé après 5 minutes sans vidage complet du journal de sortie.',
    limits: commerceLimits,
  },
];

export const metricVersions = (source: 'navigation' | 'commerce') =>
  Object.fromEntries(METRICS.filter((m) => m.source === source).map((m) => [m.id, m.version]));
