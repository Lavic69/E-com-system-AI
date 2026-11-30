import { useState } from 'react';
import './checkout.css';

export interface Attempt {
  id: string; state: string; amountMinor: number; currencyCode: string; methodCode: string;
  incident: string | null; errorCode: string | null; providerPaymentId: string | null; vendurePaymentId: string | null;
  createdAt: string; observedAt: string;
}
export interface CheckoutOrder {
  orderId: string; orderCode: string; orderState: string; totalMinor: number; currencyCode: string;
  customerEmail: string | null; orderPlacedAt: string | null; environment: string | null;
  reservation: { state: string; expiresAt: string; resolvedAt: string | null } | null;
  attempts: Attempt[];
  confirmation: { state: string; attempts: number; sentAt: string | null; evidenceRef: string | null; errorCode: string | null } | null;
}

type Tone = 'confirmed' | 'attention' | 'blocked' | 'neutral';
type Filter = 'todo' | 'open' | 'paid' | 'all';
const OPEN = ['prepared', 'submitted', 'pending', 'cancel_pending', 'unknown'];

const attemptLabels: Record<string, string> = {
  prepared: 'Préparé, non transmis', submitted: 'Transmis, réponse attendue', pending: 'En attente du prestataire',
  authorized: 'Autorisé', settled: 'Réglé', declined: 'Refusé', cancel_pending: 'Annulation demandée',
  cancelled: 'Annulé', unknown: 'Issue inconnue',
};
const incidentMessages: Record<string, string> = {
  SETTLED_AFTER_CLOSE: 'Le prestataire annonce un règlement pour un paiement déjà clos (refusé, annulé ou échu). La commande n’a pas été confirmée. Remboursez ce paiement chez le prestataire : le remboursement depuis l’administration n’est pas encore disponible.',
  ORDER_CHANGED_AFTER_PAYMENT: 'Le montant réglé n’est plus celui de la commande. Elle n’est pas confirmée et son stock reste retenu. Remboursez le paiement chez le prestataire ou régularisez la commande avec le client.',
  PROVIDER_MISMATCH: 'La réponse du prestataire ne correspond pas à la demande envoyée (montant ou transaction). Rien n’a été confirmé. Vérifiez ce paiement chez le prestataire.',
  CONTRADICTORY_PROVIDER_STATE: 'Le prestataire a annoncé un refus après un règlement enregistré. La commande reste payée ; vérifiez ce paiement chez le prestataire.',
};

const amount = (minor: number, currency: string) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format(minor / 100);
const date = (value: string) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

/** Ce que le marchand doit savoir d’abord : la raison, puis ce qu’elle implique. */
export function reading(order: CheckoutOrder): { label: string; tone: Tone; filter: Exclude<Filter, 'all'>; message?: string } {
  const latest = order.attempts[0];
  const incident = order.attempts.find(attempt => attempt.incident);
  if (incident) return { label: 'Incident à traiter', tone: 'blocked', filter: 'todo',
    message: incidentMessages[incident.incident!] ?? 'Le paiement présente une contradiction. Vérifiez-le chez le prestataire.' };
  if (order.orderState === 'PaymentSettled' || order.orderState === 'PaymentAuthorized') {
    if (order.confirmation && order.confirmation.state !== 'sent') {
      return { label: 'Payée, confirmation non remise', tone: 'attention', filter: 'todo',
        message: order.confirmation.state === 'uncertain'
          ? 'Le message de confirmation est peut-être parti, sans accusé de réception. Il ne sera pas renvoyé automatiquement : prévenez le client si nécessaire.'
          : 'La commande est payée. Le message de confirmation n’a pas encore été remis ; l’envoi reprend automatiquement, sans doublon.' };
    }
    return { label: 'Payée', tone: 'confirmed', filter: 'paid' };
  }
  if (!latest) return { label: 'Sans paiement', tone: 'neutral', filter: 'open' };
  if (latest.state === 'unknown' || latest.state === 'cancel_pending') return { label: 'Paiement à rapprocher', tone: 'attention', filter: 'todo',
    message: 'Le prestataire n’a pas confirmé l’issue de ce paiement. Le stock reste retenu et aucun autre paiement n’est accepté pour cette commande. Le rapprochement reprend automatiquement ; la commande ne sera confirmée que sur un règlement prouvé.' };
  if (OPEN.includes(latest.state)) return { label: 'Paiement en attente', tone: 'attention', filter: 'open',
    message: 'Le paiement est en cours chez le prestataire. Le stock est retenu jusqu’à son issue.' };
  if (latest.state === 'declined') return { label: 'Paiement refusé', tone: 'neutral', filter: 'open',
    message: order.reservation?.state === 'held'
      ? 'Le prestataire a refusé ce paiement. Le stock reste retenu jusqu’à l’échéance : le client peut réessayer.'
      : 'Le prestataire a refusé ce paiement. Le stock a été libéré.' };
  return { label: 'Paiement annulé', tone: 'neutral', filter: 'open',
    message: order.reservation?.state === 'held' ? 'Paiement annulé. Le stock reste retenu jusqu’à l’échéance de la retenue.' : 'Paiement annulé. Le stock a été libéré.' };
}

function stock(order: CheckoutOrder): string {
  const reservation = order.reservation;
  if (!reservation) return 'Aucun stock retenu';
  switch (reservation.state) {
    case 'confirmed': return 'Stock réservé pour la préparation';
    case 'held': return `Stock retenu jusqu’au ${date(reservation.expiresAt)}`;
    case 'payment_pending': return 'Stock retenu pendant le paiement';
    case 'uncertain': return 'Stock retenu tant que l’issue est inconnue';
    case 'expired': return 'Stock libéré à l’échéance';
    default: return 'Stock libéré';
  }
}

function Detail({ order, canAct, busy, onCancel, onCheck }: {
  order: CheckoutOrder; canAct: boolean; busy: boolean; onCancel: (attemptId: string) => void; onCheck: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const view = reading(order);
  const latest = order.attempts[0];
  const settled = order.attempts.find(attempt => attempt.state === 'settled');
  const open = order.attempts.find(attempt => OPEN.includes(attempt.state) && !attempt.incident);
  const paid = order.orderState === 'PaymentSettled' || order.orderState === 'PaymentAuthorized';
  const confirmation = order.confirmation;
  return (
    <article className="cko-order" aria-label={`Commande ${order.orderCode}`}>
      <header className="cko-order-header">
        <div>
          <p className="cko-eyebrow">Commande</p>
          <h2>{order.orderCode}</h2>
          <p className="cko-metadata">{order.customerEmail ?? 'Client sans adresse email'} · {amount(order.totalMinor, order.currencyCode)}</p>
        </div>
        <span className={`cko-state cko-${view.tone}`}>{view.label}</span>
      </header>
      {view.message && <p className={`cko-notice cko-${view.tone}`} role="status">{view.message}</p>}

      <ol className="cko-chain" aria-label="État de la commande, du paiement et de la confirmation">
        <li className={paid ? 'cko-done' : ''}>
          <span className="cko-step">Commande</span>
          <strong>{paid ? 'Confirmée' : order.orderState === 'ArrangingPayment' ? 'En attente de paiement' : order.orderState === 'Cancelled' ? 'Annulée' : 'Revenue au panier'}</strong>
          <small>{order.orderPlacedAt ? `Passée le ${date(order.orderPlacedAt)}` : stock(order)}</small>
          {order.orderPlacedAt && <small>{stock(order)}</small>}
        </li>
        <li className={settled ? 'cko-done' : ''}>
          <span className="cko-step">Paiement</span>
          <strong>{latest ? attemptLabels[latest.state] ?? latest.state : 'Aucun paiement'}</strong>
          <small>{latest ? `${amount(latest.amountMinor, latest.currencyCode)} · constaté le ${date(latest.observedAt)}` : 'Aucune tentative enregistrée'}</small>
        </li>
        <li className={confirmation?.state === 'sent' ? 'cko-done' : ''}>
          <span className="cko-step">Confirmation au client</span>
          <strong>{!confirmation ? (paid ? 'Aucun message prévu' : 'Après le paiement') : confirmation.state === 'sent' ? 'Message remis' : confirmation.state === 'uncertain' ? 'Remise inconnue' : 'Envoi en cours'}</strong>
          <small>{confirmation?.sentAt ? `Le ${date(confirmation.sentAt)}` : confirmation ? `${confirmation.attempts} essai${confirmation.attempts > 1 ? 's' : ''}` : 'Un seul message par commande'}</small>
        </li>
      </ol>

      <div className="cko-actions">
        <a href={`/dashboard/orders/${encodeURIComponent(order.orderId)}`}>Ouvrir la commande</a>
        {canAct && open && (confirming ? (
          <span className="cko-confirm" role="group" aria-label="Confirmer l’annulation du paiement">
            <span>Annuler ce paiement chez le prestataire ? S’il est déjà réglé, la commande sera confirmée.</span>
            <button type="button" className="cko-danger" disabled={busy} onClick={() => { setConfirming(false); onCancel(open.id); }}>Annuler le paiement</button>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)}>Garder</button>
          </span>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={onCheck}>{busy ? 'Vérification…' : 'Vérifier maintenant'}</button>
            <button type="button" disabled={busy} onClick={() => setConfirming(true)}>Annuler le paiement…</button>
          </>
        ))}
        {!canAct && open && <span className="cko-metadata">Votre rôle ne permet pas d’annuler ou de relancer ce paiement.</span>}
      </div>

      <section aria-labelledby={`cko-attempts-${order.orderId}`}>
        <h3 id={`cko-attempts-${order.orderId}`}>Tentatives de paiement · {order.attempts.length}</h3>
        <ul className="cko-attempts">
          {order.attempts.map(attempt => (
            <li key={attempt.id}>
              <span className={`cko-dot cko-${attempt.incident ? 'blocked' : attempt.state === 'settled' ? 'confirmed' : OPEN.includes(attempt.state) ? 'attention' : 'neutral'}`} aria-hidden="true" />
              <div>
                <strong>{attemptLabels[attempt.state] ?? attempt.state}{attempt.incident ? ' · incident' : ''}</strong>
                <small>Demandé le {date(attempt.createdAt)} · {attempt.methodCode}</small>
              </div>
              <span className="cko-amount">{amount(attempt.amountMinor, attempt.currencyCode)}</span>
            </li>
          ))}
        </ul>
        {confirmation?.evidenceRef && (
          <p className="cko-evidence"><span>Preuve de remise du message</span><code>{confirmation.evidenceRef}</code></p>
        )}
        {order.environment === 'simulation' && (
          <p className="cko-metadata">Prestataire simulé et transport email local de test : aucun débit réel, aucune remise dans une boîte réelle.</p>
        )}
        <details>
          <summary>Consulter les références</summary>
          <dl className="cko-trace">
            {order.attempts.map(attempt => (
              <div key={attempt.id}>
                <dt>Tentative {attempt.id}</dt>
                <dd>Prestataire : {attempt.providerPaymentId ?? 'inconnu'}</dd>
                <dd>Paiement de la commande : {attempt.vendurePaymentId ?? 'aucun'}</dd>
                <dd>Motif conservé : {attempt.incident ?? attempt.errorCode ?? 'aucun'}</dd>
              </div>
            ))}
          </dl>
        </details>
      </section>
    </article>
  );
}

export function PaymentsView({ orders, loading, error, allowed, canAct, refreshing, busy, actionError, onRefresh, onCancel, onCheck }: {
  orders: CheckoutOrder[]; loading: boolean; error: boolean; allowed: boolean; canAct: boolean; refreshing: boolean; busy: boolean;
  actionError: string | null; onRefresh: () => void; onCancel: (attemptId: string) => void; onCheck: () => void;
}) {
  const [filter, setFilter] = useState<Filter | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const counts = { todo: 0, open: 0, paid: 0, all: orders.length };
  for (const order of orders) counts[reading(order).filter]++;
  // Ce qui demande une action passe d’abord ; sans rien à traiter, toute la liste.
  const active: Filter = filter ?? (counts.todo ? 'todo' : 'all');
  const visible = orders.filter(order => active === 'all' || reading(order).filter === active);
  const selected = visible.find(order => order.orderId === selectedId) ?? visible[0];
  const filters: Array<[Filter, string]> = [['todo', 'À traiter'], ['open', 'En cours'], ['paid', 'Payées'], ['all', 'Toutes']];
  return (
    <div className="cko-screen">
      <div className="cko-intro">
        <p>Pour chaque commande : le paiement constaté, le stock retenu et le message envoyé au client.</p>
        {allowed && <button type="button" className="cko-refresh" onClick={onRefresh} disabled={refreshing}>{refreshing ? 'Actualisation…' : 'Actualiser'}</button>}
      </div>
      {!allowed ? (
        <p className="cko-empty" role="alert">Accès refusé. Votre rôle ne permet pas de lire les commandes et leurs paiements.</p>
      ) : loading ? (
        <p className="cko-empty" role="status">Chargement des paiements…</p>
      ) : error ? (
        <p className="cko-empty" role="alert">Les paiements n’ont pas pu être chargés. Vérifiez votre connexion puis actualisez.</p>
      ) : orders.length === 0 ? (
        <div className="cko-empty">
          <h2>Aucun paiement sur ce canal</h2>
          <p>Les commandes apparaîtront ici dès qu’un client aura lancé un paiement.</p>
        </div>
      ) : (
        <>
          <div className="cko-filters" role="group" aria-label="Filtrer les commandes">
            {filters.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={active === key} onClick={() => { setFilter(key); setSelectedId(null); }}>
                {label} <span>{counts[key]}</span>
              </button>
            ))}
          </div>
          {actionError && <p className="cko-notice cko-blocked" role="alert">{actionError}</p>}
          {visible.length === 0 ? (
            <p className="cko-empty" role="status">{active === 'todo' ? 'Rien à traiter : aucun paiement incertain, aucun incident, aucune confirmation en retard.' : 'Aucune commande dans cette vue.'}</p>
          ) : (
            <div className="cko-layout">
              <nav className="cko-list" aria-label="Commandes">
                {visible.map(order => {
                  const view = reading(order);
                  return (
                    <button key={order.orderId} type="button" aria-current={selected?.orderId === order.orderId ? 'true' : undefined} onClick={() => setSelectedId(order.orderId)}>
                      <span className={`cko-reason cko-${view.tone}`}><span className="cko-dot" aria-hidden="true" />{view.label}</span>
                      <strong>{order.orderCode}</strong>
                      <small>{amount(order.totalMinor, order.currencyCode)}{order.attempts[0] ? ` · ${date(order.attempts[0].observedAt)}` : ''}</small>
                    </button>
                  );
                })}
                {orders.length === 100 && <p className="cko-metadata">Les 100 commandes les plus récentes sont affichées.</p>}
              </nav>
              {selected && <Detail key={selected.orderId} order={selected} canAct={canAct} busy={busy} onCancel={onCancel} onCheck={onCheck} />}
            </div>
          )}
        </>
      )}
    </div>
  );
}
