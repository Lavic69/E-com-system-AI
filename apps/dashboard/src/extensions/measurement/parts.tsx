import { useChannel } from '@vendure/dashboard';
import type { ReactNode } from 'react';
import {
  ago,
  type Collection,
  type CollectionReport,
  dateTime,
  day,
  definitionFor,
  isPlain,
  type MetricDefinition,
  presetPeriod,
  presets,
  type ReadError,
  type ScreenState,
  stateExplanations,
  stateLabels,
  tolerance,
} from './model';
import './measurement.css';

export function StateBadge({ state }: { state: ScreenState }) {
  return (
    <span className={`msr-state msr-state-${state}`} data-state={state}>
      {stateLabels[state]}
    </span>
  );
}

// Ouvre la définition dans la page et y place le focus.
function openDefinition(id: string) {
  const target = document.getElementById(`msr-def-${id}`) as HTMLDetailsElement | null;
  if (!target) return;
  target.open = true;
  target.scrollIntoView({ block: 'start' });
  target.querySelector('summary')?.focus();
}

export function DefinitionLink({ id, definitions, version, children }: {
  id: string;
  definitions?: MetricDefinition[];
  version: number | null;
  children: ReactNode;
}) {
  const definition = definitionFor(definitions, id, version);
  return (
    <a
      className="msr-metric-link"
      href={`#msr-def-${id}`}
      onClick={(event) => {
        event.preventDefault();
        openDefinition(id);
      }}
    >
      {children}
      <span className="msr-version">
        {version === null ? 'version inconnue' : `v${version}`}
        {definition?.effectiveFrom ? ` du ${day(definition.effectiveFrom)}` : ''}
      </span>
    </a>
  );
}

// Un chiffre, sa métrique datée et son état. Une valeur absente n'est jamais rendue comme zéro.
export function Figure({ id, label, value, state, definitions, version, note }: {
  id: string;
  label: string;
  value: string | null;
  state: ScreenState;
  definitions?: MetricDefinition[];
  version: number | null;
  note?: string;
}) {
  return (
    <div className="msr-figure" data-metric={id} data-state={state}>
      <dt>
        <DefinitionLink id={id} definitions={definitions} version={version}>
          {label}
        </DefinitionLink>
      </dt>
      <dd>
        <span className="msr-value" data-value={value ?? ''}>
          {value ?? '—'}
        </span>
        {value === null && <span className="msr-novalue">Aucune valeur</span>}
        {!isPlain(state) && <StateBadge state={state} />}
        {note && <small>{note}</small>}
      </dd>
    </div>
  );
}

const sourceNames = { navigation: 'Navigation du site', commerce: 'Commandes et paiements' } as const;

export function CollectionPanel({ collection }: { collection: Collection }) {
  const states: ScreenState[] = collection.conditions.length ? collection.conditions : ['current'];
  return (
    <section className="msr-source" aria-label={`Collecte : ${sourceNames[collection.source]}`} data-source={collection.source}>
      <header>
        <h3>{sourceNames[collection.source]}</h3>
        <div className="msr-badges">
          {states.map((state) => (
            <StateBadge key={state} state={state} />
          ))}
        </div>
      </header>
      <dl className="msr-facts">
        <div>
          <dt>Dernière collecte</dt>
          <dd data-field="lastSeenAt">
            {collection.lastSeenAt ? (
              <>
                <time dateTime={collection.lastSeenAt}>{dateTime(collection.lastSeenAt)}</time>
                <small>{ago(collection.lastSeenAt)}</small>
              </>
            ) : (
              'Jamais reçue'
            )}
          </dd>
        </div>
        <div>
          <dt>Collecte depuis</dt>
          <dd>{collection.firstSeenAt ? <time dateTime={collection.firstSeenAt}>{dateTime(collection.firstSeenAt)}</time> : '—'}</dd>
        </div>
        <div>
          <dt>Retard toléré</dt>
          <dd>{tolerance(collection.toleranceMs)}</dd>
        </div>
        <div>
          <dt>Anomalies ouvertes</dt>
          <dd>{collection.openAnomalies}</dd>
        </div>
      </dl>
      <ul className="msr-explanations">
        {states.map((state) => (
          <li key={state}>{stateExplanations[state]}</li>
        ))}
      </ul>
    </section>
  );
}

export function FixtureNotice({ reading, report }: { reading?: { containsFixtures: boolean }; report?: CollectionReport }) {
  const sources = report?.registeredSources.filter((s) => s.fixture) ?? [];
  if (!reading?.containsFixtures && !sources.length) return null;
  return (
    <div className="msr-notice msr-notice-fixture" role="note" data-fixture="true">
      <strong>Données de remplacement</strong>
      <p>
        Les ventes viennent de l’émetteur de test de S22a{sources.length ? ` (${sources.map((s) => s.module).join(', ')})` : ''}, pas
        d’une source de paiement réelle : S20 n’est pas raccordé. Les commandes sont de vraies commandes Vendure locales avec un
        paiement fictif. Ces chiffres ne valent pas pour une boutique en activité.
      </p>
    </div>
  );
}

export function ReadStatus({ loading, error, onRetry }: { loading: boolean; error: ReadError | null; onRetry: () => void }) {
  if (loading)
    return (
      <div className="msr-status" role="status" aria-live="polite" data-screen-state="loading">
        <StateBadge state="loading" />
        <p>{stateExplanations.loading}</p>
      </div>
    );
  if (!error) return null;
  if (error.kind === 'forbidden')
    return (
      <div className="msr-status msr-status-refused" role="alert" data-screen-state="forbidden">
        <strong>Accès refusé</strong>
        <p>{error.detail}</p>
      </div>
    );
  return (
    <div className="msr-status msr-status-failed" role="alert" data-screen-state="failed">
      <StateBadge state="failed" />
      <p>{error.detail}</p>
      <button type="button" className="msr-button" onClick={onRetry}>
        Relancer le calcul
      </button>
    </div>
  );
}

export interface Filters {
  from: string;
  to: string;
  currency: string;
}

export function FilterBar({ filters, onChange, currencies, currencyNote }: {
  filters: Filters;
  onChange: (next: Filters) => void;
  currencies: string[];
  currencyNote?: string;
}) {
  const { channels, activeChannel, setActiveChannel } = useChannel();
  const active = presets.find((p) => {
    const period = presetPeriod(p.days);
    return period.from === filters.from && period.to === filters.to;
  });
  return (
    <form className="msr-filters" aria-label="Filtres" onSubmit={(event) => event.preventDefault()}>
      <label>
        <span>Marché</span>
        <select value={activeChannel?.id ?? ''} onChange={(event) => setActiveChannel(event.target.value)} name="market">
          {channels.map((channel) => (
            <option key={channel.id} value={channel.id}>
              {channel.code === '__default_channel__' ? 'Canal par défaut (transversal)' : channel.code}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Période (jours UTC)</legend>
        <div className="msr-presets">
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active?.id === preset.id}
              onClick={() => onChange({ ...filters, ...presetPeriod(preset.days) })}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="msr-dates">
          <label>
            <span>Du</span>
            <input type="date" name="from" value={filters.from} required onChange={(e) => e.target.value && onChange({ ...filters, from: e.target.value })} />
          </label>
          <label>
            <span>Au</span>
            <input type="date" name="to" value={filters.to} required onChange={(e) => e.target.value && onChange({ ...filters, to: e.target.value })} />
          </label>
        </div>
      </fieldset>
      <label>
        <span>Devise</span>
        <select
          name="currency"
          value={filters.currency}
          disabled={!!currencyNote}
          onChange={(event) => onChange({ ...filters, currency: event.target.value })}
          aria-describedby={currencyNote ? 'msr-currency-note' : undefined}
        >
          <option value="">Chaque devise séparément</option>
          {currencies.map((currency) => (
            <option key={currency} value={currency}>
              {currency}
            </option>
          ))}
        </select>
        {currencyNote && <small id="msr-currency-note">{currencyNote}</small>}
      </label>
    </form>
  );
}

export function Definitions({ ids, definitions, versions }: {
  ids: string[];
  definitions?: MetricDefinition[];
  versions: Record<string, number>;
}) {
  return (
    <section className="msr-definitions" aria-labelledby="msr-definitions-title" id="msr-definitions">
      <h3 id="msr-definitions-title">Définitions des chiffres affichés</h3>
      <p className="msr-muted">Chaque chiffre porte la version de la métrique qui l’a produit. Une définition modifiée change de version et de date.</p>
      {ids.map((id) => {
        const version = versions[id] ?? null;
        const definition = definitionFor(definitions, id, version);
        return (
          <details key={id} id={`msr-def-${id}`} className="msr-definition">
            <summary>
              <span>{definition?.label ?? id}</span>
              <code>{id}</code>
              <span className="msr-version">
                {definition ? `version ${definition.version}${definition.effectiveFrom ? `, en vigueur depuis le ${day(definition.effectiveFrom)}` : ''}` : `version ${version ?? '?'} introuvable`}
              </span>
            </summary>
            {definition ? (
              <dl className="msr-facts msr-facts-wide">
                <div><dt>Déclencheur</dt><dd>{definition.trigger}</dd></div>
                <div><dt>Population</dt><dd>{definition.population}</dd></div>
                <div><dt>Marché</dt><dd>{definition.market}</dd></div>
                <div><dt>Devise</dt><dd>{definition.currency}</dd></div>
                <div><dt>Période</dt><dd>{definition.period}</dd></div>
                <div><dt>Dénominateur</dt><dd>{definition.denominator ?? 'Aucun'}</dd></div>
                <div><dt>Retard</dt><dd>{definition.delay}</dd></div>
                <div>
                  <dt>Limites</dt>
                  <dd>
                    <ul>{definition.limits.map((limit) => <li key={limit}>{limit}</li>)}</ul>
                  </dd>
                </div>
              </dl>
            ) : (
              <p role="alert">Le registre ne contient pas cette version : ce chiffre ne doit pas être interprété.</p>
            )}
          </details>
        );
      })}
    </section>
  );
}
