export interface MeasurementSource {
  kind: 'server' | 'provider';
  module: string;
  accountId: string | null;
  // Émetteur de remplacement en attendant S20 : ses faits restent signalés dans chaque lecture.
  fixture?: boolean;
}

export interface MeasurementOptions {
  // Seules ces sources, enregistrées côté serveur, alimentent les ventes.
  sources: MeasurementSource[];
  // Nombre maximal d'événements de navigation conservés par session et par jour.
  dailyHitsPerSession?: number;
  // Silence toléré avant de signaler un retard.
  commerceToleranceMs?: number;
  navigationToleranceMs?: number;
}

export const MEASUREMENT_OPTIONS = Symbol('MEASUREMENT_OPTIONS');
export const COMMERCE_CONSUMER = 'measurement-commerce-v1';
export const SHOP_WIDE = '*';
export const MAX_PERIOD_DAYS = 92;
export const MAX_RECONCILED_ORDERS = 5000;

export type Source = 'navigation' | 'commerce';
export interface Note {
  kind: string;
  ref: string;
  channelId: string | null;
  day: string | null;
  detail: Record<string, unknown>;
}
