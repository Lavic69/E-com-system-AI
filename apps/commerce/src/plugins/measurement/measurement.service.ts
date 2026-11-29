import { Inject, Injectable } from '@nestjs/common';
import { Order, RequestContext } from '@vendure/core';
import { In, type EntityManager } from 'typeorm';
import { marketFor } from '../operations/authority';
import { digest } from '../operations/canonical';
import { refuse, type Event } from '../operations/contracts';
import { eventDigest, receiveEvent } from '../operations/journal';
import { OperationsService } from '../operations/operations.service';
import {
  COMMERCE_TYPES,
  commerceConsumer,
  defaultChannelId,
  eventRef,
  marketChannel,
  projectFromAuthority,
  sourceOf,
  type ProjectionContext,
  validCommercePayload,
} from './commerce';
import { METRICS, metricVersions } from './metrics';
import { funnelStep, hitDigest, parseNavigationHit, sessionUnit } from './navigation';
import {
  COMMERCE_CONSUMER,
  MAX_PERIOD_DAYS,
  MAX_RECONCILED_ORDERS,
  MEASUREMENT_OPTIONS,
  SHOP_WIDE,
  type MeasurementOptions,
  type Note,
  type Source,
} from './types';

const DAY_MS = 86_400_000;
const EVENT_ANOMALIES = ['conflict', 'gap', 'needs_reconciliation', 'quarantined'];
const FUNNEL_STEPS = [
  ['session', 'funnel.sessions'],
  ['product_view', 'funnel.product_views'],
  ['cart_add', 'funnel.cart_adds'],
  ['checkout_start', 'funnel.checkout_starts'],
] as const;

interface Period {
  from: string;
  to: string;
  start: Date;
  end: Date;
}
interface Scope {
  shopId: string;
  channelId: string;
  marketId: string;
  currencies: string[];
}
type Aggregate = { day: string; currency: string; orders: number; placedMinor: number; settledMinor: number };

function parsePeriod(from: string, to: string): Period {
  const valid = (value: unknown): value is string =>
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!valid(from) || !valid(to)) refuse('INVALID_PERIOD');
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(new Date(`${to}T00:00:00Z`).getTime() + DAY_MS);
  if (end <= start || (end.getTime() - start.getTime()) / DAY_MS > MAX_PERIOD_DAYS) refuse('INVALID_PERIOD');
  return { from, to, start, end };
}

@Injectable()
export class MeasurementService {
  constructor(
    private readonly operations: OperationsService,
    @Inject(MEASUREMENT_OPTIONS) readonly options: MeasurementOptions,
  ) {}

  private get shopId() {
    return this.operations.options.shopId;
  }

  private scope(ctx: RequestContext, api: 'admin' | 'shop'): Scope {
    if (ctx.apiType !== api) refuse('FORBIDDEN');
    const market = marketFor(this.operations.options, ctx.channel);
    if (!market) refuse('CONTEXT_NOT_ALLOWED');
    return {
      shopId: this.shopId,
      channelId: String(ctx.channelId),
      marketId: market.marketId,
      currencies: market.currencies,
    };
  }

  private async note(manager: EntityManager, source: Source, note: Note) {
    await manager.query(
      `INSERT INTO s22_anomaly(shop_id,channel_id,source,kind,ref,day,detail) VALUES($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT(shop_id,kind,ref) DO UPDATE SET detail=EXCLUDED.detail, day=EXCLUDED.day,
         detected_at=CASE WHEN s22_anomaly.resolved_at IS NULL THEN s22_anomaly.detected_at ELSE now() END,
         resolved_at=NULL`,
      [this.shopId, note.channelId, source, note.kind, note.ref, note.day, note.detail],
    );
  }

  private async seen(manager: EntityManager, channelId: string, source: Source) {
    await manager.query(
      `INSERT INTO s22_source_state(shop_id,channel_id,source) VALUES($1,$2,$3)
       ON CONFLICT(shop_id,channel_id,source) DO UPDATE SET last_seen_at=now()`,
      [this.shopId, channelId, source],
    );
  }

  // --- Collecte publique de navigation -------------------------------------------------------

  // Seule écriture ouverte au public. Elle ne touche que s22_nav_hit, s22_funnel_unit et l'état de
  // collecte ; aucune table de commande, de paiement ou du journal S12 n'est atteinte.
  async collectNavigation(ctx: RequestContext, input: unknown) {
    const scope = this.scope(ctx, 'shop');
    const hit = parseNavigationHit(input);
    if (!hit) refuse('INVALID_NAVIGATION_EVENT');
    const unit = sessionUnit(scope.shopId, scope.channelId, hit.sessionId);
    const digest = hitDigest(hit, unit);
    const cap = this.options.dailyHitsPerSession ?? 200;
    return this.operations.transaction(ctx, async (manager) => {
      // Sérialise les réceptions d'une même session : le plafond ne peut pas être dépassé en parallèle.
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`s22:unit:${unit}`]);
      const [{ day }] = await manager.query(`SELECT (now() AT TIME ZONE 'UTC')::date::text AS day`);
      const [existing] = await manager.query(
        'SELECT digest FROM s22_nav_hit WHERE shop_id=$1 AND channel_id=$2 AND event_key=$3',
        [scope.shopId, scope.channelId, hit.eventKey],
      );
      if (existing) {
        if (existing.digest === digest) return { status: 'duplicate' };
        await this.note(manager, 'navigation', {
          kind: 'nav_conflict',
          ref: `${scope.channelId}:${hit.eventKey}`,
          channelId: scope.channelId,
          day,
          detail: { code: 'SAME_KEY_DIFFERENT_CONTENT' },
        });
        return { status: 'conflict' };
      }
      const [{ count }] = await manager.query(
        'SELECT count(*)::int AS count FROM s22_nav_hit WHERE shop_id=$1 AND channel_id=$2 AND day=$3 AND unit=$4',
        [scope.shopId, scope.channelId, day, unit],
      );
      if (count >= cap) {
        await this.note(manager, 'navigation', {
          kind: 'nav_capped',
          ref: `${scope.channelId}:${day}:${unit}`,
          channelId: scope.channelId,
          day,
          detail: { code: 'DAILY_SESSION_CAP', cap },
        });
        return { status: 'capped' };
      }
      await manager.query(
        'INSERT INTO s22_nav_hit(shop_id,channel_id,event_key,digest,market_id,day,step,unit) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [scope.shopId, scope.channelId, hit.eventKey, digest, scope.marketId, day, hit.step, unit],
      );
      await manager.query(
        `INSERT INTO s22_funnel_unit(shop_id,channel_id,market_id,day,step,unit)
         SELECT $1,$2,$3,$4,step,$5 FROM unnest($6::text[]) AS step ON CONFLICT DO NOTHING`,
        [scope.shopId, scope.channelId, scope.marketId, day, unit, [...new Set(['session', funnelStep(hit.step)])]],
      );
      await this.seen(manager, scope.channelId, 'navigation');
      return { status: 'counted' };
    });
  }

  // --- Réception des événements de commande et de paiement -------------------------------------

  // Point d'entrée du consommateur : à appeler depuis la remise du journal de sortie S12.
  // Un événement d'un autre domaine retourne 'ignored' sans rien écrire.
  async receive(event: Event): Promise<string> {
    if (!event || typeof event !== 'object' || !COMMERCE_TYPES.has(event.type)) return 'ignored';
    return this.operations.transaction(RequestContext.empty(), (manager) => this.receiveIn(manager, event));
  }

  private async receiveIn(manager: EntityManager, event: Event): Promise<string> {
    // Verrou partagé : une reconstruction complète exclut les réceptions concurrentes.
    await manager.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 0))', [`s22:sales:${this.shopId}`]);
    // Provenance : l'événement doit avoir été validé par une transaction de ce serveur.
    let known = false;
    try {
      const [row] = await manager.query('SELECT digest FROM s12_outbox WHERE id=$1', [event.eventId]);
      known = row?.digest === eventDigest(event);
    } catch {
      known = false;
    }
    const channelId = typeof event.scope?.channelId === 'string' ? event.scope.channelId : null;
    if (!known) {
      await this.note(manager, 'commerce', {
        kind: 'provenance_refused',
        ref: String(event.eventId).slice(0, 160),
        channelId,
        day: null,
        detail: { code: 'NOT_IN_OUTBOX' },
      });
      return 'refused';
    }
    const notes: Note[] = [];
    const context: ProjectionContext = { operations: this.operations.options, measurement: this.options, notes };
    let status = await receiveEvent(manager, this.shopId, commerceConsumer(context), event);
    if (status === 'applied' && context.unconfirmed) status = await this.defer(manager, event);
    for (const note of notes) await this.note(manager, 'commerce', note);
    if (EVENT_ANOMALIES.includes(status))
      await this.note(manager, 'commerce', {
        kind: `event_${status}`,
        ref: eventRef(event),
        channelId,
        day: null,
        detail: { type: event.type, aggregateId: event.aggregate.id, sequence: event.sequence },
      });
    // 'stale' : un état plus récent du même agrégat est déjà projeté, l'attente de cet événement est levée.
    else if ((status === 'applied' || status === 'stale') && notes.length === 0)
      await manager.query(
        `UPDATE s22_anomaly SET resolved_at=now() WHERE shop_id=$1 AND ref=$2 AND resolved_at IS NULL
         AND kind IN ('event_gap','event_needs_reconciliation','authority_mismatch')`,
        [this.shopId, eventRef(event)],
      );
    return status;
  }

  // Événement reçu à la séquence attendue mais que Vendure ne confirme pas (règlement annoncé en avance,
  // montant ou marché discordant) : aucun fait n'a été écrit. Le journal S12 l'a pourtant marqué
  // 'applied', car son contrat d'apply ne sait pas refuser. La réception redevient rejouable dans la même
  // transaction : statut 'needs_reconciliation' et curseur de l'agrégat ramené avant l'événement, pour
  // que le rapprochement le reprenne quand Vendure aura rattrapé. La clé du curseur reprend la formule
  // de journal.ts ; le scénario « en avance, dans l'ordre » de infra/tests/s22 échoue si elle diverge.
  private async defer(manager: EntityManager, event: Event): Promise<string> {
    const status = 'needs_reconciliation';
    const hash = eventDigest(event);
    await manager.query(`UPDATE s12_inbox SET status=$3 WHERE consumer_id=$1 AND digest=$2 AND status='applied'`, [
      COMMERCE_CONSUMER,
      hash,
      status,
    ]);
    await manager.query(
      `UPDATE s12_reception SET status=$3
       WHERE id=(SELECT max(id) FROM s12_reception WHERE consumer_id=$1 AND digest=$2) AND status='applied'`,
      [COMMERCE_CONSUMER, hash, status],
    );
    const aggregateKey = digest([
      event.scope.shopId,
      event.source.kind,
      event.source.module,
      event.source.accountId,
      event.aggregate,
    ]);
    const updated = await manager.query(
      `UPDATE s12_cursor SET sequence=sequence-1 WHERE consumer_id=$1 AND aggregate_key=$2 AND sequence=$3 RETURNING 1`,
      [COMMERCE_CONSUMER, aggregateKey, event.sequence],
    );
    if (!(Array.isArray(updated[0]) ? updated[0] : updated).length) throw new Error('S22_CURSOR_NOT_REWOUND');
    return status;
  }

  // Remet les événements en attente à ce consommateur, puis date le vidage complet du journal.
  // Sans cet horodatage, un jour sans commande ne se distingue pas d'une collecte arrêtée.
  async drain(limit = 100) {
    let delivered = 0;
    while (delivered < limit && (await this.operations.deliverOne((event) => this.receive(event).then(() => undefined))))
      delivered++;
    if (delivered < limit) await this.markCaughtUp();
    return delivered;
  }

  async markCaughtUp() {
    await this.operations.transaction(RequestContext.empty(), async (manager) => {
      const [pending] = await manager.query('SELECT 1 FROM s12_outbox WHERE delivered_at IS NULL LIMIT 1');
      if (!pending) await this.seen(manager, SHOP_WIDE, 'commerce');
    });
  }

  // --- Lectures --------------------------------------------------------------------------------

  metrics() {
    return METRICS;
  }

  private async collectionState(manager: EntityManager, scope: Scope, source: Source, period?: Period) {
    const [row] = await manager.query(
      'SELECT first_seen_at, last_seen_at, now() AS now FROM s22_source_state WHERE shop_id=$1 AND channel_id=$2 AND source=$3',
      [scope.shopId, source === 'commerce' ? SHOP_WIDE : scope.channelId, source],
    );
    const anomalies: { n: number }[] = await manager.query(
      `SELECT count(*)::int AS n FROM s22_anomaly WHERE shop_id=$1 AND source=$2 AND resolved_at IS NULL
       AND (channel_id IS NULL OR channel_id=$3)
       AND ($4::date IS NULL OR day IS NULL OR day BETWEEN $4::date AND $5::date)`,
      [scope.shopId, source, scope.channelId, period?.from ?? null, period?.to ?? null],
    );
    const tolerance =
      source === 'commerce'
        ? (this.options.commerceToleranceMs ?? 300_000)
        : (this.options.navigationToleranceMs ?? 3_600_000);
    const base = { source, toleranceMs: tolerance, openAnomalies: anomalies[0].n };
    // Aucune ligne : la source n'a jamais été raccordée pour ce marché.
    if (!row) return { ...base, state: 'absent', conditions: ['absent'], firstSeenAt: null, lastSeenAt: null };
    const now: Date = row.now;
    const first: Date = row.first_seen_at;
    const last: Date = row.last_seen_at;
    const dates = { firstSeenAt: first.toISOString(), lastSeenAt: last.toISOString() };
    // Période entièrement antérieure au début de collecte : rien n'a pu être observé.
    if (period && period.end <= first) return { ...base, ...dates, state: 'absent', conditions: ['absent'] };
    const conditions: string[] = [];
    if (anomalies[0].n > 0) conditions.push('inconsistent');
    const horizon = period && period.end < now ? period.end : now;
    if (horizon.getTime() - last.getTime() > tolerance) conditions.push('late');
    if (period && (period.end > now || period.start < first)) conditions.push('incomplete');
    return { ...base, ...dates, state: conditions[0] ?? 'current', conditions };
  }

  // 'absent' ne porte aucune valeur ; zéro n'est annoncé que si la collecte couvre la période.
  private observed(collection: { state: string; conditions: string[] }, value: number) {
    if (collection.state === 'absent') return { value: null, state: 'absent' };
    if (collection.conditions.length) return { value, state: collection.state };
    return { value, state: value === 0 ? 'zero_observed' : 'observed' };
  }

  private async salesRows(manager: EntityManager, scope: Scope, period: Period) {
    return manager.query(
      `SELECT to_char(o.placed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, o.currency,
         count(*)::int AS "ordersPlaced", sum(o.total_minor)::bigint AS "placedMinor",
         sum(p.settled)::bigint AS "settledMinor", sum(p.authorized)::bigint AS "authorizedPendingMinor",
         count(*) FILTER (WHERE p.settled >= o.total_minor)::int AS "ordersSettled",
         count(*) FILTER (WHERE o.fixture)::int AS "fixtureOrders"
       FROM s22_order_fact o CROSS JOIN LATERAL (
         SELECT coalesce(sum(amount_minor) FILTER (WHERE rank=2), 0) AS settled,
                coalesce(sum(amount_minor) FILTER (WHERE rank=1), 0) AS authorized
         FROM s22_payment_fact f WHERE f.shop_id=o.shop_id AND f.order_id=o.order_id) p
       WHERE o.shop_id=$1 AND o.channel_id=$2 AND o.placed_at >= $3 AND o.placed_at < $4
       GROUP BY 1, 2 ORDER BY 1, 2`,
      [scope.shopId, scope.channelId, period.start, period.end],
    );
  }

  async sales(ctx: RequestContext, from: string, to: string) {
    const scope = this.scope(ctx, 'admin');
    const period = parsePeriod(from, to);
    return this.operations.transaction(ctx, async (manager) => {
      const collection = await this.collectionState(manager, scope, 'commerce', period);
      const absent = collection.state === 'absent';
      const keys = ['ordersPlaced', 'placedMinor', 'settledMinor', 'authorizedPendingMinor', 'ordersSettled', 'fixtureOrders'];
      const rows = absent
        ? []
        : (await this.salesRows(manager, scope, period)).map((row: Record<string, unknown>) => ({
            ...row,
            ...Object.fromEntries(keys.map((key) => [key, Number(row[key])])),
          }));
      // Un total par devise ; aucune somme entre devises n'est calculée ni exposée.
      const totals = absent
        ? null
        : scope.currencies.map((currency) => {
            const own = rows.filter((row: { currency: string }) => row.currency === currency);
            const sum = Object.fromEntries(
              keys.map((key) => [key, own.reduce((n: number, row: Record<string, number>) => n + row[key], 0)]),
            );
            return { currency, ...sum, state: this.observed(collection, sum.ordersPlaced).state };
          });
      const stray = rows.filter((row: { currency: string }) => !scope.currencies.includes(row.currency));
      return {
        scope: { shopId: scope.shopId, marketId: scope.marketId, channelId: scope.channelId },
        period: { from: period.from, to: period.to, timezone: 'UTC' },
        metricVersions: metricVersions('commerce'),
        collection,
        containsFixtures: rows.some((row: { fixtureOrders: number }) => row.fixtureOrders > 0),
        rows,
        totals: totals && [
          ...totals,
          ...[...new Set(stray.map((row: { currency: string }) => row.currency))].map((currency) => ({
            currency,
            state: 'inconsistent',
          })),
        ],
      };
    });
  }

  async funnel(ctx: RequestContext, from: string, to: string) {
    const scope = this.scope(ctx, 'admin');
    const period = parsePeriod(from, to);
    return this.operations.transaction(ctx, async (manager) => {
      const navigation = await this.collectionState(manager, scope, 'navigation', period);
      const commerce = await this.collectionState(manager, scope, 'commerce', period);
      const counts: { step: string; value: number }[] = await manager.query(
        `SELECT step, count(*)::int AS value FROM s22_funnel_unit
         WHERE shop_id=$1 AND channel_id=$2 AND day BETWEEN $3::date AND $4::date GROUP BY step`,
        [scope.shopId, scope.channelId, period.from, period.to],
      );
      const [orders] = await manager.query(
        `SELECT count(*)::int AS placed, count(*) FILTER (WHERE fixture)::int AS fixture,
           count(*) FILTER (WHERE (SELECT coalesce(sum(amount_minor),0) FROM s22_payment_fact f
             WHERE f.shop_id=o.shop_id AND f.order_id=o.order_id AND f.rank=2) >= o.total_minor)::int AS settled
         FROM s22_order_fact o WHERE shop_id=$1 AND channel_id=$2 AND placed_at >= $3 AND placed_at < $4`,
        [scope.shopId, scope.channelId, period.start, period.end],
      );
      const steps = [
        ...FUNNEL_STEPS.map(([step, metric]) => ({
          metric,
          source: 'navigation',
          unit: 'session',
          ...this.observed(navigation, counts.find((c) => c.step === step)?.value ?? 0),
        })),
        { metric: 'sales.orders_placed', source: 'commerce', unit: 'order', ...this.observed(commerce, orders.placed) },
        { metric: 'sales.orders_settled', source: 'commerce', unit: 'order', ...this.observed(commerce, orders.settled) },
      ];
      const sessions = steps[0].value;
      const placed = steps[4].value;
      return {
        scope: { shopId: scope.shopId, marketId: scope.marketId, channelId: scope.channelId },
        period: { from: period.from, to: period.to, timezone: 'UTC' },
        metricVersions: { ...metricVersions('navigation'), ...metricVersions('commerce') },
        collection: { navigation, commerce },
        containsFixtures: commerce.state !== 'absent' && orders.fixture > 0,
        steps,
        // Rapport entre unités différentes, sans lien session-commande. Laissé en fraction, non calculé
        // quand une des deux collectes manque ou que le dénominateur est nul.
        orderRate:
          sessions === null || placed === null || sessions === 0
            ? { numerator: placed, denominator: sessions, available: false }
            : { numerator: placed, denominator: sessions, available: true },
      };
    });
  }

  async collection(ctx: RequestContext) {
    const scope = this.scope(ctx, 'admin');
    return this.operations.transaction(ctx, async (manager) => {
      const anomalies = await manager.query(
        `SELECT id::text, source, kind, ref, channel_id AS "channelId", day::text, detail,
           detected_at AS "detectedAt" FROM s22_anomaly
         WHERE shop_id=$1 AND resolved_at IS NULL AND (channel_id IS NULL OR channel_id=$2)
         ORDER BY detected_at DESC, id DESC LIMIT 100`,
        [scope.shopId, scope.channelId],
      );
      const receptions = await manager.query(
        `SELECT status, count(*)::int AS count FROM s12_reception WHERE consumer_id=$1 GROUP BY status ORDER BY status`,
        [COMMERCE_CONSUMER],
      );
      const [{ pending }] = await manager.query(
        `SELECT count(*)::int AS pending FROM s12_outbox WHERE delivered_at IS NULL AND document->>'type' = ANY($1)`,
        [[...COMMERCE_TYPES]],
      );
      return {
        scope: { shopId: scope.shopId, marketId: scope.marketId, channelId: scope.channelId },
        sources: {
          navigation: await this.collectionState(manager, scope, 'navigation'),
          commerce: await this.collectionState(manager, scope, 'commerce'),
        },
        registeredSources: this.options.sources.map((s) => ({ ...s, fixture: s.fixture === true })),
        // Réceptions de transport de toute la boutique, doublons compris.
        receptions,
        pendingDeliveries: pending,
        anomalies,
      };
    });
  }

  // Acquittement humain d'une anomalie du marché. Une nouvelle occurrence la rouvre.
  async acknowledge(ctx: RequestContext, id: string) {
    const scope = this.scope(ctx, 'admin');
    if (typeof id !== 'string' || !/^[1-9][0-9]{0,17}$/.test(id)) refuse('ANOMALY_NOT_FOUND');
    return this.operations.transaction(ctx, async (manager) => {
      const rows = await manager.query(
        `UPDATE s22_anomaly SET resolved_at=now(), detail=detail || jsonb_build_object('acknowledgedBy', $4::text)
         WHERE id=$1 AND shop_id=$2 AND (channel_id IS NULL OR channel_id=$3) AND resolved_at IS NULL RETURNING id`,
        [id, scope.shopId, scope.channelId, String(ctx.activeUserId)],
      );
      // TypeORM retourne [lignes, nombre] pour un UPDATE ... RETURNING sous PostgreSQL.
      if (!(Array.isArray(rows[0]) ? rows[0] : rows).length) refuse('ANOMALY_NOT_FOUND');
      return true;
    });
  }

  // --- Rapprochement avec Vendure --------------------------------------------------------------

  private async authority(manager: EntityManager, scope: Scope, period: Period) {
    const fallback = await defaultChannelId(manager);
    const ids: { id: number }[] = await manager.query(
      `SELECT o.id FROM "order" o JOIN order_channels_channel c ON c."orderId"=o.id AND c."channelId"=$1
       WHERE o."orderPlacedAt" >= $2 AND o."orderPlacedAt" < $3 ORDER BY o.id LIMIT $4`,
      [scope.channelId, period.start, period.end, MAX_RECONCILED_ORDERS + 1],
    );
    if (ids.length > MAX_RECONCILED_ORDERS) refuse('PERIOD_TOO_LARGE');
    const orders = ids.length
      ? await manager.getRepository(Order).find({
          where: { id: In(ids.map((row) => row.id)) },
          relations: { channels: true, payments: true },
        })
      : [];
    return orders
      .filter((order) => String(marketChannel(order, fallback)?.id) === scope.channelId)
      .map((order) => ({
        orderId: String(order.id),
        day: order.orderPlacedAt!.toISOString().slice(0, 10),
        currency: String(order.currencyCode),
        totalMinor: order.totalWithTax,
        settledMinor: order.payments.filter((p) => p.state === 'Settled').reduce((n, p) => n + p.amount, 0),
      }));
  }

  private async compare(manager: EntityManager, scope: Scope, period: Period) {
    const authority = await this.authority(manager, scope, period);
    const facts: { orderId: string; day: string; currency: string; totalMinor: number; settledMinor: number }[] = (
      await manager.query(
        `SELECT o.order_id AS "orderId", to_char(o.placed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, o.currency,
           o.total_minor AS "totalMinor", (SELECT coalesce(sum(amount_minor),0) FROM s22_payment_fact f
             WHERE f.shop_id=o.shop_id AND f.order_id=o.order_id AND f.rank=2) AS "settledMinor"
         FROM s22_order_fact o WHERE o.shop_id=$1 AND o.channel_id=$2 AND o.placed_at >= $3 AND o.placed_at < $4`,
        [scope.shopId, scope.channelId, period.start, period.end],
      )
    ).map((row: Record<string, string>) => ({
      ...row,
      totalMinor: Number(row.totalMinor),
      settledMinor: Number(row.settledMinor),
    }));
    const aggregate = (items: typeof facts) => {
      const groups = new Map<string, Aggregate>();
      for (const item of items) {
        const key = `${item.day}|${item.currency}`;
        const group = groups.get(key) ?? { day: item.day, currency: item.currency, orders: 0, placedMinor: 0, settledMinor: 0 };
        group.orders++;
        group.placedMinor += item.totalMinor;
        group.settledMinor += item.settledMinor;
        groups.set(key, group);
      }
      return [...groups.values()].sort((a, b) => `${a.day}${a.currency}`.localeCompare(`${b.day}${b.currency}`));
    };
    const byId = new Map(facts.map((fact) => [fact.orderId, fact]));
    const differences: { kind: string; orderId: string; day: string; authority?: number; projection?: number }[] = [];
    for (const order of authority) {
      const fact = byId.get(order.orderId);
      byId.delete(order.orderId);
      if (!fact) differences.push({ kind: 'missing_in_projection', orderId: order.orderId, day: order.day });
      else {
        if (fact.currency !== order.currency || fact.totalMinor !== order.totalMinor)
          differences.push({ kind: 'total_mismatch', orderId: order.orderId, day: order.day, authority: order.totalMinor, projection: fact.totalMinor });
        if (fact.settledMinor !== order.settledMinor)
          differences.push({ kind: 'settled_mismatch', orderId: order.orderId, day: order.day, authority: order.settledMinor, projection: fact.settledMinor });
      }
    }
    for (const fact of byId.values()) differences.push({ kind: 'unknown_to_authority', orderId: fact.orderId, day: fact.day });
    return {
      scope: { shopId: scope.shopId, marketId: scope.marketId, channelId: scope.channelId },
      period: { from: period.from, to: period.to, timezone: 'UTC' },
      authoritativeSource: 'vendure:order,payment',
      authority: aggregate(authority),
      projection: aggregate(facts),
      differences,
      matches: differences.length === 0,
    };
  }

  // Lecture seule : compare la projection aux commandes et paiements Vendure du marché.
  reconciliation(ctx: RequestContext, from: string, to: string) {
    const scope = this.scope(ctx, 'admin');
    const period = parsePeriod(from, to);
    return this.operations.transaction(ctx, (manager) => this.compare(manager, scope, period));
  }

  // Rejoue les événements en attente de rapprochement, puis consigne les écarts restants.
  // Aucun fait n'est créé sans événement : une commande absente de la projection reste une anomalie.
  async reconcile(ctx: RequestContext, from: string, to: string) {
    const scope = this.scope(ctx, 'admin');
    const period = parsePeriod(from, to);
    const waiting: { document: Event }[] = await this.operations.transaction(ctx, (manager) =>
      manager.query(
        `SELECT document FROM s12_inbox WHERE consumer_id=$1 AND status IN ('gap','needs_reconciliation')
         AND document->'scope'->>'channelId'=$2 ORDER BY source_key LIMIT 500`,
        [COMMERCE_CONSUMER, scope.channelId],
      ),
    );
    const retried: Record<string, number> = {};
    for (const row of waiting) {
      const status = await this.receive(row.document);
      retried[status] = (retried[status] ?? 0) + 1;
    }
    return this.operations.transaction(ctx, async (manager) => {
      const report = await this.compare(manager, scope, period);
      await manager.query(
        `UPDATE s22_anomaly SET resolved_at=now() WHERE shop_id=$1 AND channel_id=$2 AND resolved_at IS NULL
         AND kind LIKE 'reconciliation_%' AND day BETWEEN $3::date AND $4::date`,
        [scope.shopId, scope.channelId, period.from, period.to],
      );
      for (const difference of report.differences)
        await this.note(manager, 'commerce', {
          kind: `reconciliation_${difference.kind}`,
          ref: difference.orderId,
          channelId: scope.channelId,
          day: difference.day,
          detail: { authority: difference.authority ?? null, projection: difference.projection ?? null },
        });
      return { ...report, retried };
    });
  }

  // --- Reconstruction --------------------------------------------------------------------------

  // Efface puis reconstruit, dans une seule transaction, la projection du marché de l'appelant depuis
  // les réceptions conservées. Les faits de vente sont relus dans Vendure ; l'ordre de rejeu est
  // indifférent. Tout est borné au canal résolu par le serveur : suppressions, rejeu, anomalies et
  // compteurs retournés. Les projections des autres marchés ne sont ni lues ni réécrites.
  async rebuild(ctx: RequestContext, projection: string) {
    const scope = this.scope(ctx, 'admin');
    if (projection !== 'sales' && projection !== 'funnel') refuse('UNKNOWN_PROJECTION');
    const own = [scope.shopId, scope.channelId];
    return this.operations.transaction(ctx, async (manager) => {
      if (projection === 'funnel') {
        await manager.query('LOCK TABLE s22_nav_hit IN SHARE ROW EXCLUSIVE MODE');
        await manager.query('DELETE FROM s22_funnel_unit WHERE shop_id=$1 AND channel_id=$2', own);
        const rows = await manager.query(
          `INSERT INTO s22_funnel_unit(shop_id,channel_id,market_id,day,step,unit)
           SELECT DISTINCT shop_id, channel_id, market_id, day, step, unit FROM (
             SELECT shop_id, channel_id, market_id, day, 'session' AS step, unit FROM s22_nav_hit
             WHERE shop_id=$1 AND channel_id=$2
             UNION ALL
             SELECT shop_id, channel_id, market_id, day, step, unit FROM s22_nav_hit
             WHERE shop_id=$1 AND channel_id=$2 AND step <> 'page_view') hits RETURNING 1`,
          own,
        );
        return { projection, rebuilt: rows.length };
      }
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`s22:sales:${scope.shopId}`]);
      // Les faits de paiement suivent leur commande (clé étrangère en cascade).
      await manager.query('DELETE FROM s22_order_fact WHERE shop_id=$1 AND channel_id=$2', own);
      // 'conflict' : le premier contenu reçu reste la référence conservée par le journal.
      const events: { document: Event }[] = await manager.query(
        `SELECT document FROM s12_inbox WHERE consumer_id=$1 AND status IN ('applied','stale','conflict')
         AND document->'scope'->>'shopId'=$2 AND document->'scope'->>'channelId'=$3 ORDER BY source_key`,
        [COMMERCE_CONSUMER, ...own],
      );
      const notes: Note[] = [];
      const context = { operations: this.operations.options, measurement: this.options, notes };
      let replayed = 0;
      for (const { document } of events) {
        if (!sourceOf(this.options, document) || !validCommercePayload(document)) continue;
        const before = notes.length;
        await projectFromAuthority(manager, context, document);
        replayed++;
        // Un événement resté sans fait à sa réception et désormais confirmé par Vendure clôt son anomalie.
        if (notes.length === before)
          await manager.query(
            `UPDATE s22_anomaly SET resolved_at=now() WHERE shop_id=$1 AND channel_id=$2 AND ref=$3
             AND kind='authority_mismatch' AND resolved_at IS NULL`,
            [...own, eventRef(document)],
          );
      }
      for (const note of notes) await this.note(manager, 'commerce', note);
      const [{ orders }] = await manager.query(
        'SELECT count(*)::int AS orders FROM s22_order_fact WHERE shop_id=$1 AND channel_id=$2',
        own,
      );
      return { projection, replayed, rebuilt: orders, unprojected: notes.length };
    });
  }
}
