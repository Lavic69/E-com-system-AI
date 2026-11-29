// Types des lectures S22 et règles d'affichage. Aucune valeur n'est recalculée ici : l'écran présente ce
// que le serveur a mesuré, avec son état. Seul le rapport « part des sessions » est dérivé, et seulement
// quand les deux termes sont observés.

export type CollectionCondition = 'absent' | 'inconsistent' | 'late' | 'incomplete';
export type ValueState = 'observed' | 'zero_observed' | 'current' | CollectionCondition;
// États propres à l'écran, en plus de ceux du serveur.
export type ScreenState = ValueState | 'loading' | 'failed';

export interface Collection {
  source: 'navigation' | 'commerce';
  state: 'current' | CollectionCondition;
  conditions: CollectionCondition[];
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  toleranceMs: number;
  openAnomalies: number;
}

export interface MetricDefinition {
  id: string;
  version: number;
  effectiveFrom?: string;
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

interface Reading {
  scope: { shopId: string; marketId: string; channelId: string };
  period: { from: string; to: string; timezone: string };
  metricVersions: Record<string, number>;
  containsFixtures: boolean;
}

export interface SalesFigures {
  ordersPlaced: number;
  placedMinor: number;
  settledMinor: number;
  authorizedPendingMinor: number;
  ordersSettled: number;
  fixtureOrders: number;
}
export interface SalesRow extends SalesFigures {
  day: string;
  currency: string;
}
// Une devise hors du marché n'a pas de chiffres : seule son incohérence est signalée.
export type SalesTotal = { currency: string; state: ValueState } & Partial<SalesFigures>;

export interface Sales extends Reading {
  collection: Collection;
  rows: SalesRow[];
  totals: SalesTotal[] | null;
}

export interface FunnelStep {
  metric: string;
  source: 'navigation' | 'commerce';
  unit: 'session' | 'order';
  value: number | null;
  state: ValueState;
}
export interface Funnel extends Reading {
  collection: { navigation: Collection; commerce: Collection };
  steps: FunnelStep[];
  orderRate: { numerator: number | null; denominator: number | null; available: boolean };
}

export interface CollectionReport {
  scope: { marketId: string; channelId: string };
  sources: { navigation: Collection; commerce: Collection };
  registeredSources: { kind: string; module: string; accountId: string | null; fixture: boolean }[];
  pendingDeliveries: number;
  anomalies: { id: string; source: string; kind: string; day: string | null; detectedAt: string }[];
}

export const stateLabels: Record<ScreenState, string> = {
  observed: 'Observé',
  current: 'À jour',
  zero_observed: 'Zéro observé',
  absent: 'Collecte absente',
  late: 'Retard',
  inconsistent: 'Incohérence',
  incomplete: 'Période incomplète',
  loading: 'Calcul en cours',
  failed: 'Calcul échoué',
};

export const stateExplanations: Record<ScreenState, string> = {
  observed: 'La collecte couvre toute la période, sans réserve.',
  current: 'La collecte couvre toute la période, sans réserve.',
  zero_observed: 'La collecte couvre toute la période et n’a rien observé : ce zéro est une mesure.',
  absent: 'Aucune collecte ne couvre cette période pour ce marché. Aucune valeur n’est affichée.',
  late: 'Le dernier signal de collecte est plus ancien que le retard toléré : des événements peuvent manquer.',
  inconsistent: 'Des anomalies de collecte restent ouvertes sur cette période : les chiffres peuvent être faux.',
  incomplete: 'La période n’est pas close ou commence avant la collecte : les chiffres vont encore évoluer.',
  loading: 'Le serveur calcule cette lecture. Aucun chiffre n’est affiché en attendant.',
  failed: 'La lecture n’a pas abouti. Aucun chiffre n’est affiché.',
};

// Un état sans réserve n'a pas besoin d'être signalé à côté de chaque chiffre.
export const isPlain = (state: ScreenState) => state === 'observed' || state === 'current';

export const metricVersion = (reading: Reading, id: string) => reading.metricVersions[id] ?? null;

export function definitionFor(definitions: MetricDefinition[] | undefined, id: string, version: number | null) {
  return definitions?.find((d) => d.id === id && d.version === version) ?? null;
}

export const money = (minor: number, currency: string) =>
  new Intl.NumberFormat('fr-BE', { style: 'currency', currency }).format(minor / 100);
export const count = (value: number) => new Intl.NumberFormat('fr-BE').format(value);
export const dateTime = (value: string) =>
  new Intl.DateTimeFormat('fr-BE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
export const day = (value: string) =>
  new Intl.DateTimeFormat('fr-BE', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));

export function ago(value: string, now = Date.now()) {
  const minutes = Math.round((now - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return 'il y a moins d’une minute';
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `il y a ${hours} h`;
  return `il y a ${Math.round(hours / 24)} jours`;
}

export const tolerance = (ms: number) => (ms >= 3_600_000 ? `${ms / 3_600_000} h` : `${Math.round(ms / 60_000)} min`);

// Erreurs de lecture : un refus du serveur n'est pas un calcul échoué.
export type ReadError = { kind: 'forbidden' | 'no_market' | 'invalid_period' | 'failed'; detail: string };
export function readError(error: unknown): ReadError {
  const value = error as { message?: string; extensions?: { code?: string } } | undefined;
  const code = value?.extensions?.code ?? '';
  const message = value?.message ?? String(error);
  if (code === 'FORBIDDEN' || /FORBIDDEN|not currently authorized/i.test(message))
    return { kind: 'forbidden', detail: 'Le serveur a refusé la lecture : votre rôle ne porte pas la permission ReadMeasurement sur ce canal.' };
  if (/CONTEXT_NOT_ALLOWED/.test(message))
    return { kind: 'no_market', detail: 'Ce canal n’est rattaché à aucun marché vendu en EUR ou en USD. Choisissez un marché.' };
  if (/INVALID_PERIOD/.test(message))
    return {
      kind: 'invalid_period',
      detail: 'Le serveur a refusé la période : la date de début doit précéder la date de fin, et la période compter 92 jours au plus.',
    };
  return { kind: 'failed', detail: 'Le serveur n’a pas répondu ou a échoué. Réessayez ; si l’échec persiste, vérifiez que l’API est disponible.' };
}

const DAY_MS = 86_400_000;
export const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
export const presets = [
  { id: 'today', label: 'Aujourd’hui', days: 1 },
  { id: '7d', label: '7 jours', days: 7 },
  { id: '30d', label: '30 jours', days: 30 },
] as const;
export const presetPeriod = (days: number, now = Date.now()) => ({ from: isoDay(now - (days - 1) * DAY_MS), to: isoDay(now) });
