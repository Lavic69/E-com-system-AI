import {
  api,
  defineDashboardExtension,
  Page,
  FullWidthPageBlock,
  PageLayout,
  PageTitle,
  useChannel,
} from '@vendure/dashboard';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  type CollectionReport,
  count,
  day,
  type Funnel,
  type MetricDefinition,
  metricVersion,
  money,
  presetPeriod,
  readError,
  type Sales,
  type SalesTotal,
  type ScreenState,
} from './model';
import { CollectionPanel, Definitions, DefinitionLink, FilterBar, type Filters, FixtureNotice, Figure, ReadStatus, StateBadge } from './parts';

const STORAGE_KEY = 's22-measurement-filters';
// Filtres partagés entre le tunnel et les ventes pendant la session du navigateur.
function useFilters() {
  const [filters, setFilters] = useState<Filters>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
      if (saved?.from && saved?.to) return { currency: '', ...saved };
    } catch {
      // Valeur illisible : période par défaut.
    }
    return { ...presetPeriod(7), currency: '' };
  });
  const update = (next: Filters) => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setFilters(next);
  };
  return [filters, update] as const;
}

// Les lectures ne sont pas conditionnées à la permission connue du navigateur : le serveur décide,
// et son refus est affiché tel quel.
function useMeasurement<T>(name: 'measurementSales' | 'measurementFunnel', filters: Filters) {
  const { activeChannel } = useChannel();
  return useQuery({
    queryKey: ['s22', name, activeChannel?.id, filters.from, filters.to],
    queryFn: () =>
      api
        .query<Record<string, T>>(`query($from:String!,$to:String!){${name}(from:$from,to:$to)}`, { from: filters.from, to: filters.to })
        .then((data) => data[name]),
    retry: false,
    refetchOnWindowFocus: false,
  });
}
function useContext() {
  const { activeChannel } = useChannel();
  const definitions = useQuery({
    queryKey: ['s22', 'metrics'],
    queryFn: () => api.query<{ measurementMetrics: MetricDefinition[] }>('query{measurementMetrics}').then((d) => d.measurementMetrics),
    retry: false,
    staleTime: 300_000,
  });
  const report = useQuery({
    queryKey: ['s22', 'collection', activeChannel?.id],
    queryFn: () => api.query<{ measurementCollection: CollectionReport }>('query{measurementCollection}').then((d) => d.measurementCollection),
    retry: false,
    refetchOnWindowFocus: false,
  });
  return { definitions: definitions.data, report };
}

function Intro({ children, refreshing, onRefresh }: { children: string; refreshing: boolean; onRefresh: () => void }) {
  return (
    <div className="msr-intro">
      <p>{children}</p>
      <button type="button" className="msr-button" onClick={onRefresh} disabled={refreshing} aria-busy={refreshing}>
        {refreshing ? 'Calcul en cours…' : 'Recalculer'}
      </button>
    </div>
  );
}

function PeriodLine({ reading }: { reading: { period: { from: string; to: string }; scope: { marketId: string } } }) {
  const { from, to } = reading.period;
  return (
    <p className="msr-muted msr-period" data-period={`${from}/${to}`}>
      Marché <code>{reading.scope.marketId}</code> · {from === to ? day(from) : `du ${day(from)} au ${day(to)}`} (UTC)
    </p>
  );
}

const SALES_METRICS = [
  'sales.orders_placed',
  'sales.placed_amount',
  'sales.settled_amount',
  'sales.authorized_pending_amount',
  'sales.orders_settled',
];

function CurrencySales({ total, sales, definitions, collectionState }: {
  total: SalesTotal;
  sales: Sales;
  definitions?: MetricDefinition[];
  collectionState: ScreenState;
}) {
  const { currency } = total;
  const known = total.ordersPlaced !== undefined;
  const state: ScreenState = collectionState === 'absent' ? 'absent' : total.state;
  const v = (id: string) => metricVersion(sales, id);
  const show = (value: number | undefined, format: (n: number) => string) => (state === 'absent' || value === undefined ? null : format(value));
  const rows = sales.rows.filter((row) => row.currency === currency);
  return (
    <section className="msr-currency" aria-labelledby={`msr-currency-${currency}`} data-currency={currency} data-state={state}>
      <header>
        <h3 id={`msr-currency-${currency}`}>{currency}</h3>
        <StateBadge state={state} />
      </header>
      {!known && state !== 'absent' && (
        <p className="msr-notice">Devise étrangère à ce marché : des commandes y sont projetées sans être attendues. Vérifiez la configuration du canal.</p>
      )}
      <dl className="msr-figures">
        <Figure id="sales.orders_placed" label="Commandes passées" value={show(total.ordersPlaced, count)} state={state} definitions={definitions} version={v('sales.orders_placed')} />
        <Figure id="sales.placed_amount" label="Montant commandé" value={show(total.placedMinor, (n) => money(n, currency))} state={state} definitions={definitions} version={v('sales.placed_amount')} />
        <Figure id="sales.settled_amount" label="Encaissements bruts" value={show(total.settledMinor, (n) => money(n, currency))} state={state} definitions={definitions} version={v('sales.settled_amount')} note="Avant remboursements" />
        <Figure id="sales.authorized_pending_amount" label="Autorisé en attente" value={show(total.authorizedPendingMinor, (n) => money(n, currency))} state={state} definitions={definitions} version={v('sales.authorized_pending_amount')} />
        <Figure
          id="sales.orders_settled"
          label="Commandes entièrement réglées"
          value={show(total.ordersSettled, count)}
          state={state}
          definitions={definitions}
          version={v('sales.orders_settled')}
          note={state !== 'absent' && total.ordersPlaced !== undefined ? `sur ${count(total.ordersPlaced)} passées` : undefined}
        />
      </dl>
      {!!total.fixtureOrders && (
        <p className="msr-muted" data-fixture-orders={total.fixtureOrders}>
          Dont {count(total.fixtureOrders)} commande{total.fixtureOrders > 1 ? 's' : ''} rapportée{total.fixtureOrders > 1 ? 's' : ''} par l’émetteur de remplacement.
        </p>
      )}
      {state !== 'absent' && (
        <div className="msr-table-wrap">
          <table className="msr-table">
            <caption>Par jour de commande, en {currency}. Les jours sans commande projetée ne sont pas listés.</caption>
            <thead>
              <tr>
                <th scope="col">Jour (UTC)</th>
                <th scope="col">Commandes</th>
                <th scope="col">Commandé</th>
                <th scope="col">Encaissé</th>
                <th scope="col">Autorisé</th>
                <th scope="col">Réglées</th>
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                rows.map((row) => (
                  <tr key={row.day}>
                    <th scope="row">{day(row.day)}</th>
                    <td>{count(row.ordersPlaced)}</td>
                    <td>{money(row.placedMinor, currency)}</td>
                    <td>{money(row.settledMinor, currency)}</td>
                    <td>{money(row.authorizedPendingMinor, currency)}</td>
                    <td>{count(row.ordersSettled)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6}>Aucune commande projetée sur la période.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function SalesPage() {
  const [filters, setFilters] = useFilters();
  const { activeChannel } = useChannel();
  const query = useMeasurement<Sales>('measurementSales', filters);
  const { definitions, report } = useContext();
  const sales = query.data;
  const channelCurrencies = (activeChannel?.availableCurrencyCodes ?? []).map(String).filter((c) => c === 'EUR' || c === 'USD');
  const currencies = sales?.totals ? sales.totals.map((t) => t.currency) : channelCurrencies;
  // Collecte absente : une carte sans valeur par devise du marché, jamais des zéros.
  const totals: SalesTotal[] = sales?.totals ?? channelCurrencies.map((currency) => ({ currency, state: 'absent' }));
  // Une devise enregistrée sur un autre marché ne s'applique pas ici : sans correspondance, toutes les devises du marché restent visibles.
  const currency = currencies.includes(filters.currency) ? filters.currency : '';
  const shown = totals.filter((t) => !currency || t.currency === currency);
  return (
    <Page pageId="measurement-sales">
      <PageTitle>Ventes</PageTitle>
      <PageLayout>
        <FullWidthPageBlock blockId="measurement-sales">
          <div className="msr-screen" data-view="sales">
            <Intro refreshing={query.isFetching} onRefresh={() => void Promise.all([query.refetch(), report.refetch()])}>
              Commandes et encaissements bruts du marché, confirmés par Vendure. Une ligne par devise : EUR et USD ne sont jamais additionnés.
            </Intro>
            <FixtureNotice reading={sales} report={report.data} />
            <FilterBar filters={{ ...filters, currency }} onChange={setFilters} currencies={currencies} />
            <ReadStatus loading={query.isPending} error={query.isError ? readError(query.error) : null} onRetry={() => void query.refetch()} />
            {sales && !query.isError && (
              <>
                <PeriodLine reading={sales} />
                <CollectionPanel collection={sales.collection} />
                <div className="msr-currencies">
                  {shown.map((total) => (
                    <CurrencySales key={total.currency} total={total} sales={sales} definitions={definitions} collectionState={sales.collection.state} />
                  ))}
                  {!totals.length && <p className="msr-notice">Ce marché n’a pas de devise EUR ou USD à mesurer.</p>}
                </div>
                <p className="msr-muted">Marge, revenu net, remboursements, ROAS et attribution ne sont pas mesurés ici.</p>
                <Definitions ids={SALES_METRICS} definitions={definitions} versions={sales.metricVersions} />
              </>
            )}
          </div>
        </FullWidthPageBlock>
      </PageLayout>
    </Page>
  );
}

const STEP_LABELS: Record<string, string> = {
  'funnel.sessions': 'Sessions',
  'funnel.product_views': 'Vue produit',
  'funnel.cart_adds': 'Ajout au panier',
  'funnel.checkout_starts': 'Début de commande',
  'sales.orders_placed': 'Commandes passées',
  'sales.orders_settled': 'Commandes entièrement réglées',
};
const unitLabel = { session: 'sessions', order: 'commandes' } as const;

function FunnelPage() {
  const [filters, setFilters] = useFilters();
  const query = useMeasurement<Funnel>('measurementFunnel', filters);
  const { definitions, report } = useContext();
  const funnel = query.data;
  const sessions = funnel?.steps[0];
  const base = sessions && sessions.state !== 'absent' && sessions.value ? sessions.value : null;
  return (
    <Page pageId="measurement-funnel">
      <PageTitle>Tunnel</PageTitle>
      <PageLayout>
        <FullWidthPageBlock blockId="measurement-funnel">
          <div className="msr-screen" data-view="funnel">
            <Intro refreshing={query.isFetching} onRefresh={() => void Promise.all([query.refetch(), report.refetch()])}>
              Sessions du site par étape, puis commandes confirmées par Vendure. Les deux unités ne sont pas reliées : aucune session n’est attribuée à une commande.
            </Intro>
            <FixtureNotice reading={funnel} report={report.data} />
            <FilterBar
              filters={filters}
              onChange={setFilters}
              currencies={[]}
              currencyNote="Le tunnel compte des sessions et des commandes, sans montant : la devise ne s’y applique pas."
            />
            <ReadStatus loading={query.isPending} error={query.isError ? readError(query.error) : null} onRetry={() => void query.refetch()} />
            {funnel && !query.isError && (
              <>
                <PeriodLine reading={funnel} />
                <div className="msr-sources">
                  <CollectionPanel collection={funnel.collection.navigation} />
                  <CollectionPanel collection={funnel.collection.commerce} />
                </div>
                {(['navigation', 'commerce'] as const).map((source) => (
                  <section key={source} className="msr-steps" aria-labelledby={`msr-steps-${source}`} data-source={source}>
                    <h3 id={`msr-steps-${source}`}>{source === 'navigation' ? 'Étapes de navigation (unité : session)' : 'Ventes (unité : commande)'}</h3>
                    <ol>
                      {funnel.steps
                        .filter((step) => step.source === source)
                        .map((step) => {
                          const absent = step.state === 'absent' || step.value === null;
                          const share = source === 'navigation' && base && !absent ? (step.value as number) / base : null;
                          return (
                            <li key={step.metric} className="msr-step" data-metric={step.metric} data-state={step.state}>
                              <div className="msr-step-head">
                                <DefinitionLink id={step.metric} definitions={definitions} version={metricVersion(funnel, step.metric)}>
                                  {STEP_LABELS[step.metric] ?? step.metric}
                                </DefinitionLink>
                                <span className="msr-value" data-value={absent ? '' : String(step.value)}>
                                  {absent ? '—' : count(step.value as number)}
                                </span>
                                {absent && <span className="msr-novalue">Aucune valeur</span>}
                                {step.state !== 'observed' && <StateBadge state={step.state} />}
                              </div>
                              {share !== null && (
                                <div className="msr-bar" aria-hidden="true">
                                  <span style={{ width: `${Math.round(share * 100)}%` }} />
                                </div>
                              )}
                              {share !== null && step.metric !== 'funnel.sessions' && (
                                <small>
                                  {Math.round(share * 100)} % des {unitLabel.session} ({count(step.value as number)} sur {count(base as number)})
                                </small>
                              )}
                            </li>
                          );
                        })}
                    </ol>
                  </section>
                ))}
                <section className="msr-rate" aria-labelledby="msr-rate-title" data-available={String(funnel.orderRate.available)}>
                  <h3 id="msr-rate-title">Taux de commande</h3>
                  {funnel.orderRate.available ? (
                    <p data-rate={`${funnel.orderRate.numerator}/${funnel.orderRate.denominator}`}>
                      <strong>
                        {count(funnel.orderRate.numerator as number)} commandes pour {count(funnel.orderRate.denominator as number)} sessions
                      </strong>{' '}
                      sur la période. Rapport entre deux unités non reliées, laissé en fraction.
                    </p>
                  ) : (
                    <p data-rate="">Non calculé : une des deux collectes manque ou aucune session n’est observée.</p>
                  )}
                </section>
                <Definitions ids={funnel.steps.map((s) => s.metric)} definitions={definitions} versions={funnel.metricVersions} />
              </>
            )}
          </div>
        </FullWidthPageBlock>
      </PageLayout>
    </Page>
  );
}

defineDashboardExtension({
  navSections: [{ id: 'measurement', title: 'Mesure', order: 60 }],
  routes: [
    {
      path: '/measurement/funnel',
      component: () => <FunnelPage />,
      navMenuItem: { sectionId: 'measurement', title: 'Tunnel', requiresPermission: ['ReadMeasurement'] },
    },
    {
      path: '/measurement/sales',
      component: () => <SalesPage />,
      navMenuItem: { sectionId: 'measurement', title: 'Ventes', requiresPermission: ['ReadMeasurement'] },
    },
  ],
});
