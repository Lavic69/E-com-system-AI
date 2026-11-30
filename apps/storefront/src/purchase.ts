import type { IncomingMessage, ServerResponse } from 'node:http';
import { ApiError, shopAs, type ShopSession } from './api.ts';
import { escape } from './html.ts';
import type { ThemeIdentity } from './theme/identity.ts';
import { formatPrice } from './theme/render.ts';
import type { PublishedSite } from './types.ts';

/**
 * Purchase path of the published shop (G2): cart, delivery, S20 quote and stock reservation, payment, confirmation.
 * Every page here belongs to one buyer: it is rendered at each request and never enters the public cache.
 * The browser never confirms a purchase: only the state of the order read from the API does.
 */
export interface PurchaseOptions {
  /** `simulator`: the payment step offers the outcomes of the local test simulator. Absent: no online payment. */
  payment?: 'simulator';
}

export interface PurchaseRequest {
  request: IncomingMessage;
  response: ServerResponse;
  apiUrl: string;
  site: PublishedSite;
  market: string;
  language: string;
  /** What follows `/<market>/<language>/commande`. */
  path: string;
  theme: ThemeIdentity;
  headers: Record<string, string>;
  options: PurchaseOptions;
  /** Navigation measurement of this request's browser session; never throws. */
  measure(step: 'cart_add' | 'checkout_start'): Promise<void>;
}

const texts = {
  fr: {
    cart: 'Votre commande', empty: 'Votre panier est vide.', back: 'Retour à la boutique', remove: 'Retirer', quantity: 'Quantité',
    delivery: 'Livraison', email: 'Adresse e-mail', firstName: 'Prénom', lastName: 'Nom', street: 'Adresse', city: 'Ville', postalCode: 'Code postal', country: 'Pays',
    toPayment: 'Calculer le total et réserver', payment: 'Paiement', subtotal: 'Articles', shipping: 'Livraison', taxes: 'dont taxes', total: 'Total à payer',
    held: 'Votre commande est réservée jusqu’à', pay: 'Payer', edit: 'Modifier la commande', add: 'Ajouter au panier',
    simulated: 'Paiement de test : simulateur local, aucun débit réel.', outcome: 'Issue du paiement de test',
    outcomes: { sim_ok: 'Carte acceptée', sim_declined: 'Carte refusée', sim_pending: 'Paiement en attente de confirmation' },
    noPayment: 'Le paiement en ligne n’est pas disponible sur cette boutique pour le moment. Votre commande reste réservée jusqu’à l’heure indiquée.',
    pending: 'Votre paiement est en cours de vérification. Ne payez pas une seconde fois : cette page indiquera le résultat.', refresh: 'Actualiser',
    confirmed: 'Commande confirmée', confirmedLine: 'Votre paiement est enregistré. Conservez le numéro de commande ci-dessous.', paid: 'Total payé',
    notConfirmed: 'Commande non confirmée', notConfirmedLine: 'Cette commande n’est pas payée. Aucun montant n’est enregistré.', order: 'Commande',
    errors: {
      INSUFFICIENT_STOCK_ERROR: 'Ce produit n’est plus disponible dans la quantité demandée.', CHECKOUT_STOCK_UNAVAILABLE: 'Le dernier exemplaire vient d’être réservé par un autre acheteur. Rien n’a été débité.',
      CHECKOUT_QUOTE_CHANGED: 'Le total de la commande a changé. Vérifiez le nouveau total avant de payer.', CHECKOUT_MARKET_MISMATCH: 'Cette boutique ne livre pas dans ce pays.',
      CHECKOUT_ADDRESS_REQUIRED: 'Indiquez une adresse de livraison.', CHECKOUT_INCOMPLETE: 'La commande est incomplète : vérifiez l’adresse et la livraison.',
      CHECKOUT_PAYMENT_IN_PROGRESS: 'Un paiement est déjà en cours pour cette commande.', CHECKOUT_PAYMENT_UNAVAILABLE: 'Le paiement en ligne est indisponible pour le moment. Rien n’a été débité.',
      PAYMENT_DECLINED: 'Le paiement a été refusé. Rien n’a été débité. Vous pouvez réessayer.', NO_SHIPPING: 'Aucun mode de livraison n’est disponible pour cette adresse.',
      INVALID_FORM: 'Complétez tous les champs du formulaire.', EMAIL_ADDRESS_CONFLICT_ERROR: 'Cette adresse e-mail appartient à un compte client. Utilisez une autre adresse.',
      DEFAULT: 'La commande n’a pas pu être mise à jour. Rien n’a été débité. Réessayez.',
    },
  },
  en: {
    cart: 'Your order', empty: 'Your cart is empty.', back: 'Back to the shop', remove: 'Remove', quantity: 'Quantity',
    delivery: 'Delivery', email: 'Email address', firstName: 'First name', lastName: 'Last name', street: 'Address', city: 'City', postalCode: 'Postal code', country: 'Country',
    toPayment: 'Calculate the total and reserve', payment: 'Payment', subtotal: 'Items', shipping: 'Shipping', taxes: 'including taxes', total: 'Total to pay',
    held: 'Your order is reserved until', pay: 'Pay', edit: 'Change the order', add: 'Add to cart',
    simulated: 'Test payment: local simulator, no real charge.', outcome: 'Test payment outcome',
    outcomes: { sim_ok: 'Card accepted', sim_declined: 'Card declined', sim_pending: 'Payment awaiting confirmation' },
    noPayment: 'Online payment is not available in this shop yet. Your order stays reserved until the time shown.',
    pending: 'Your payment is being verified. Do not pay a second time: this page will show the result.', refresh: 'Refresh',
    confirmed: 'Order confirmed', confirmedLine: 'Your payment is recorded. Keep the order number below.', paid: 'Total paid',
    notConfirmed: 'Order not confirmed', notConfirmedLine: 'This order is not paid. No amount is recorded.', order: 'Order',
    errors: {
      INSUFFICIENT_STOCK_ERROR: 'This product is no longer available in the requested quantity.', CHECKOUT_STOCK_UNAVAILABLE: 'The last item has just been reserved by another buyer. Nothing was charged.',
      CHECKOUT_QUOTE_CHANGED: 'The order total has changed. Check the new total before paying.', CHECKOUT_MARKET_MISMATCH: 'This shop does not deliver to this country.',
      CHECKOUT_ADDRESS_REQUIRED: 'Enter a delivery address.', CHECKOUT_INCOMPLETE: 'The order is incomplete: check the address and the delivery.',
      CHECKOUT_PAYMENT_IN_PROGRESS: 'A payment is already in progress for this order.', CHECKOUT_PAYMENT_UNAVAILABLE: 'Online payment is unavailable right now. Nothing was charged.',
      PAYMENT_DECLINED: 'The payment was declined. Nothing was charged. You can try again.', NO_SHIPPING: 'No delivery method is available for this address.',
      INVALID_FORM: 'Fill in every field of the form.', EMAIL_ADDRESS_CONFLICT_ERROR: 'This email address belongs to a customer account. Use another address.',
      DEFAULT: 'The order could not be updated. Nothing was charged. Try again.',
    },
  },
};
type Texts = typeof texts.fr;
const textsFor = (language: string): Texts => language.startsWith('fr') ? texts.fr : texts.en;

const ORDER = 'id code state currencyCode totalWithTax total subTotalWithTax shippingWithTax lines{id quantity linePriceWithTax productVariant{id name sku}} shippingAddress{countryCode}';
interface Order {
  id: string; code: string; state: string; currencyCode: string; totalWithTax: number; total: number; subTotalWithTax: number; shippingWithTax: number;
  lines: { id: string; quantity: number; linePriceWithTax: number; productVariant: { id: string; name: string; sku: string } }[];
  shippingAddress: { countryCode: string | null } | null;
}
interface Attempt { state: string; errorCode: string | null; incident: string | null }
type Result<T> = T & { errorCode?: string; message?: string };

const tokenPattern = /^[A-Za-z0-9_-]{16,200}$/;
const codePattern = /^[A-Z0-9]{8,32}$/;
const idPattern = /^[0-9]{1,10}$/;
/** States in which the order is not paid: nothing may be presented as a purchase. */
const UNPAID = new Set(['Created', 'Draft', 'AddingItems', 'ArrangingPayment', 'Cancelled']);
/** A payment whose outcome is not known yet: no second attempt may start. */
const OPEN_ATTEMPT = new Set(['prepared', 'submitted', 'pending', 'authorized', 'cancel_pending', 'unknown']);

class Refusal extends Error { readonly code: string; constructor(code: string) { super(code); this.code = code; } }
/** Native Vendure mutations answer with an error result instead of throwing. */
function unwrap<T>(value: Result<T>): T { if (value.errorCode) throw new Refusal(value.errorCode); return value; }

function readCookies(request: IncomingMessage) {
  const result = new Map<string, string>();
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) result.set(part.slice(0, index).trim(), part.slice(index + 1).trim());
  }
  return result;
}

async function readForm(request: IncomingMessage): Promise<URLSearchParams> {
  if (!(request.headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded')) throw new Refusal('INVALID_FORM');
  let raw = '';
  for await (const chunk of request) { raw += chunk; if (raw.length > 8192) throw new Refusal('INVALID_FORM'); }
  return new URLSearchParams(raw);
}

/**
 * A form is only accepted from a page of this shop. Browsers say so with `Sec-Fetch-Site`; the ones that
 * do not send it must send this shop's origin (they send `null` under a `no-referrer` policy, hence `same-origin` here).
 */
function sameOrigin(request: IncomingMessage) {
  const site = request.headers['sec-fetch-site'];
  if (typeof site === 'string') return site === 'same-origin';
  return request.headers.origin === `http://${request.headers.host}`;
}

export async function handlePurchase(input: PurchaseRequest): Promise<void> {
  const { request, response, apiUrl, site, market, language, path, theme, options } = input;
  const labels = textsFor(language);
  const base = `/${market}/${language}`;
  const home = `${base}/commande`;
  const jar = readCookies(request);
  const saved = jar.get(`sfo_${market}`);
  const session: ShopSession = { channelToken: site.channel.token, languageCode: language, authToken: saved && tokenPattern.test(saved) ? saved : undefined };
  const knownCode = jar.get(`sfc_${market}`);
  const cookies: string[] = [];
  const keep = (name: string, value: string, maxAge: number) => cookies.push(`${name}_${market}=${value}; Path=/${market}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`);
  const call = async <T>(query: string, variables: Record<string, unknown> = {}) => {
    const before = session.authToken;
    const data = await shopAs<T>(apiUrl, session, query, variables);
    if (session.authToken && session.authToken !== before && tokenPattern.test(session.authToken)) keep('sfo', session.authToken, 86_400);
    return data;
  };
  const headers = () => ({ ...input.headers, ...(cookies.length ? { 'set-cookie': cookies } : {}) }) as Record<string, string | string[]>;
  const redirect = (location: string) => { response.writeHead(303, { ...headers(), location }); response.end(); };
  const money = (minor: number) => escape(formatPrice(minor, site.channel.defaultCurrencyCode, language));
  const page = (status: number, title: string, body: string, state: string) => {
    response.writeHead(status, { ...headers(), 'content-type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html>
<html lang="${escape(language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escape(title)}</title>
<link rel="stylesheet" href="${theme.cssPath}">
</head>
<body data-state="${escape(state)}" data-market="${escape(market)}" data-language="${escape(language)}" data-currency="${escape(site.channel.defaultCurrencyCode)}">
<main class="shop" lang="${escape(language)}">
  <header class="shop__header"><a class="shop__home" href="${escape(base)}">${escape(labels.back)}</a></header>
  <h1 class="shop__title">${escape(title)}</h1>
  ${body}
</main>
</body>
</html>`);
  };
  const notice = (code: string | undefined) => code
    ? `<p class="notice notice--blocked" role="alert" data-error="${escape(code)}">${escape((labels.errors as Record<string, string>)[code] ?? labels.errors.DEFAULT)}</p>` : '';
  const lines = (order: Order, editable: boolean) => `<ul class="cart">${order.lines.map(line => `<li class="cart__line" data-sku="${escape(line.productVariant.sku)}">
    <span class="cart__name">${escape(line.productVariant.name)}</span><span class="cart__quantity">${escape(labels.quantity)} ${line.quantity}</span>
    <span class="cart__price" data-price="${line.linePriceWithTax}">${money(line.linePriceWithTax)}</span>
    ${editable ? `<form method="post" action="${escape(home)}/retrait"><input type="hidden" name="line" value="${escape(line.id)}"><button class="button button--quiet" type="submit">${escape(labels.remove)}</button></form>` : ''}</li>`).join('')}</ul>`;
  const activeOrder = async () => (await call<{ activeOrder: Order | null }>(`{activeOrder{${ORDER}}}`)).activeOrder;

  async function cartPage(status = 200, error?: string, values = new URLSearchParams()) {
    const order = session.authToken ? await activeOrder() : null;
    if (!order?.lines.length) { page(status, labels.cart, `${notice(error)}<p class="cart__empty">${escape(labels.empty)}</p>`, 'cart-empty'); return; }
    if (order.state === 'ArrangingPayment' && !error) { redirect(`${home}/paiement`); return; }
    const { availableCountries: countries } = await call<{ availableCountries: { code: string; name: string }[] }>('{availableCountries{code name}}');
    const field = (name: string, label: string, type = 'text', autocomplete = 'off') =>
      `<label class="field"><span>${escape(label)}</span><input name="${name}" type="${type}" required maxlength="120" autocomplete="${autocomplete}" value="${escape(values.get(name) ?? '')}"></label>`;
    page(status, labels.cart, `${notice(error)}${lines(order, true)}
  <p class="cart__total"><span>${escape(labels.subtotal)}</span> <strong data-subtotal="${order.subTotalWithTax}">${money(order.subTotalWithTax)}</strong></p>
  <form class="form" method="post" action="${escape(home)}/livraison"><h2>${escape(labels.delivery)}</h2>
    ${field('email', labels.email, 'email', 'email')}${field('firstName', labels.firstName, 'text', 'given-name')}${field('lastName', labels.lastName, 'text', 'family-name')}
    ${field('street', labels.street, 'text', 'street-address')}${field('postalCode', labels.postalCode, 'text', 'postal-code')}${field('city', labels.city, 'text', 'address-level2')}
    <label class="field"><span>${escape(labels.country)}</span><select name="country" required autocomplete="country">${countries.map(country =>
    `<option value="${escape(country.code)}"${values.get('country') === country.code ? ' selected' : ''}>${escape(country.name)}</option>`).join('')}</select></label>
    <button class="button" type="submit">${escape(labels.toPayment)}</button></form>`, 'cart');
  }

  async function paymentPage(status = 200, error?: string) {
    const data = session.authToken ? await call<{ activeOrder: Order | null; activeCheckoutReservation: { fingerprint: string; quoteCurrent: boolean | null; expiresAt: string } | null; activeCheckoutPayment: Attempt | null }>(
      `{activeOrder{${ORDER}} activeCheckoutReservation{fingerprint quoteCurrent expiresAt} activeCheckoutPayment{state errorCode incident}}`) : null;
    const order = data?.activeOrder;
    if (!order) { redirect(knownCode && codePattern.test(knownCode) ? `${home}/confirmation/${knownCode}` : home); return; }
    const reservation = data.activeCheckoutReservation;
    if (order.state !== 'ArrangingPayment' || !reservation) { redirect(home); return; }
    const summary = `${lines(order, false)}<dl class="totals">
    <div><dt>${escape(labels.subtotal)}</dt><dd>${money(order.subTotalWithTax)}</dd></div>
    <div><dt>${escape(labels.shipping)}</dt><dd>${money(order.shippingWithTax)}</dd></div>
    <div><dt>${escape(labels.taxes)}</dt><dd>${money(order.totalWithTax - order.total)}</dd></div>
    <div class="totals__total"><dt>${escape(labels.total)}</dt><dd data-total="${order.totalWithTax}" data-currency="${escape(order.currencyCode)}">${money(order.totalWithTax)}</dd></div></dl>
  <p class="cart__hold">${escape(labels.held)} <time datetime="${escape(reservation.expiresAt)}">${escape(new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(new Date(reservation.expiresAt)))}</time>.</p>`;
    if (data.activeCheckoutPayment && OPEN_ATTEMPT.has(data.activeCheckoutPayment.state)) {
      page(status, labels.payment, `${summary}<p class="notice notice--attention" role="status" data-payment="pending">${escape(labels.pending)}</p>
  <p><a class="button" href="${escape(home)}/paiement">${escape(labels.refresh)}</a></p>`, 'payment-pending');
      return;
    }
    const edit = `<form method="post" action="${escape(home)}/modifier"><button class="button button--quiet" type="submit">${escape(labels.edit)}</button></form>`;
    if (options.payment !== 'simulator') { page(status, labels.payment, `${notice(error)}${summary}<p class="notice notice--attention" data-payment="unavailable">${escape(labels.noPayment)}</p>${edit}`, 'payment-unavailable'); return; }
    page(status, labels.payment, `${notice(error)}${summary}
  <form class="form" method="post" action="${escape(home)}/paiement"><input type="hidden" name="fingerprint" value="${escape(reservation.fingerprint)}">
    <p class="notice notice--info" data-payment="simulator">${escape(labels.simulated)}</p>
    <label class="field"><span>${escape(labels.outcome)}</span><select name="instrument" required>${Object.entries(labels.outcomes).map(([value, label]) => `<option value="${value}">${escape(label)}</option>`).join('')}</select></label>
    <button class="button" type="submit">${escape(labels.pay)} ${money(order.totalWithTax)}</button></form>${edit}`, 'payment');
  }

  async function post(action: string) {
    const form = await readForm(request);
    if (action === 'ajout') {
      const variant = form.get('variant') ?? '';
      if (!idPattern.test(variant)) throw new Refusal('INVALID_FORM');
      unwrap((await call<{ addItemToOrder: Result<{ id?: string }> }>(
        'mutation($v:ID!){addItemToOrder(productVariantId:$v,quantity:1){... on Order{id} ... on ErrorResult{errorCode message}}}', { v: variant })).addItemToOrder);
      await input.measure('cart_add');
      redirect(home);
    } else if (action === 'retrait') {
      const line = form.get('line') ?? '';
      if (!idPattern.test(line)) throw new Refusal('INVALID_FORM');
      unwrap((await call<{ removeOrderLine: Result<{ id?: string }> }>('mutation($l:ID!){removeOrderLine(orderLineId:$l){... on Order{id} ... on ErrorResult{errorCode message}}}', { l: line })).removeOrderLine);
      redirect(home);
    } else if (action === 'modifier') {
      unwrap((await call<{ transitionOrderToState: Result<{ id?: string }> | null }>(
        'mutation{transitionOrderToState(state:"AddingItems"){... on Order{id} ... on OrderStateTransitionError{errorCode message}}}')).transitionOrderToState ?? {});
      redirect(home);
    } else if (action === 'livraison') {
      const value = (name: string) => (form.get(name) ?? '').trim();
      const fields = ['email', 'firstName', 'lastName', 'street', 'postalCode', 'city', 'country'];
      if (fields.some(name => !value(name) || value(name).length > 120) || !/^[^@\s]+@[^@\s]+$/.test(value('email')) || !/^[A-Z]{2}$/.test(value('country'))) {
        await cartPage(422, 'INVALID_FORM', form); return;
      }
      try {
        const error = '... on ErrorResult{errorCode message}';
        unwrap((await call<{ setCustomerForOrder: Result<{ id?: string }> }>(`mutation($i:CreateCustomerInput!){setCustomerForOrder(input:$i){... on Order{id} ${error}}}`,
          { i: { emailAddress: value('email'), firstName: value('firstName'), lastName: value('lastName') } })).setCustomerForOrder);
        const address = { fullName: `${value('firstName')} ${value('lastName')}`, streetLine1: value('street'), city: value('city'), postalCode: value('postalCode'), countryCode: value('country') };
        unwrap((await call<{ setOrderShippingAddress: Result<{ id?: string }> }>(`mutation($i:CreateAddressInput!){setOrderShippingAddress(input:$i){... on Order{id} ${error}}}`, { i: address })).setOrderShippingAddress);
        unwrap((await call<{ setOrderBillingAddress: Result<{ id?: string }> }>(`mutation($i:CreateAddressInput!){setOrderBillingAddress(input:$i){... on Order{id} ${error}}}`, { i: address })).setOrderBillingAddress);
        const { eligibleShippingMethods: methods } = await call<{ eligibleShippingMethods: { id: string }[] }>('{eligibleShippingMethods{id}}');
        if (!methods.length) throw new Refusal('NO_SHIPPING');
        unwrap((await call<{ setOrderShippingMethod: Result<{ id?: string }> }>(`mutation($m:[ID!]!){setOrderShippingMethod(shippingMethodId:$m){... on Order{id} ${error}}}`, { m: [methods[0].id] })).setOrderShippingMethod);
        // S20: the server quotes the order for the declared market context, then holds the stock on that exact quote.
        const context = { currencyCode: site.channel.defaultCurrencyCode, languageCode: language, countryCode: value('country') };
        const { checkoutQuote: quote } = await call<{ checkoutQuote: { orderCode: string; fingerprint: string } }>('query($c:CheckoutContextInput!){checkoutQuote(context:$c){orderCode fingerprint}}', { c: context });
        await call('mutation($c:CheckoutContextInput!,$f:String!){reserveCheckout(context:$c,fingerprint:$f){state}}', { c: context, f: quote.fingerprint });
        if (codePattern.test(quote.orderCode)) keep('sfc', quote.orderCode, 86_400);
      } catch (error) {
        if (!(error instanceof Refusal) && !(error instanceof ApiError && error.code !== 'API_UNAVAILABLE')) throw error;
        await cartPage(409, error.code, form); return;
      }
      await input.measure('checkout_start');
      redirect(`${home}/paiement`);
    } else if (action === 'paiement') {
      const instrument = form.get('instrument') ?? '';
      const fingerprint = form.get('fingerprint') ?? '';
      if (options.payment !== 'simulator' || !Object.hasOwn(labels.outcomes, instrument) || !/^sha256:[0-9a-f]{64}$/.test(fingerprint)) throw new Refusal('INVALID_FORM');
      const { eligiblePaymentMethods: methods } = await call<{ eligiblePaymentMethods: { code: string; isEligible: boolean }[] }>('{eligiblePaymentMethods{code isEligible}}');
      const method = methods.find(item => item.isEligible);
      if (!method) throw new Refusal('CHECKOUT_PAYMENT_UNAVAILABLE');
      let attempt: Attempt & { orderCode: string };
      try {
        attempt = (await call<{ payCheckout: Attempt & { orderCode: string } }>(
          'mutation($f:String!,$m:String!,$i:String!){payCheckout(fingerprint:$f,method:$m,instrument:$i){state errorCode incident orderCode}}', { f: fingerprint, m: method.code, i: instrument })).payCheckout;
      } catch (error) {
        if (!(error instanceof ApiError) || error.code === 'API_UNAVAILABLE') throw error;
        await paymentPage(409, error.code); return;
      }
      if (codePattern.test(attempt.orderCode)) keep('sfc', attempt.orderCode, 86_400);
      if (attempt.state === 'declined') { await paymentPage(402, 'PAYMENT_DECLINED'); return; }
      // Settled or still open: the next page reads the order itself. The payment answer alone confirms nothing.
      redirect(attempt.state === 'settled' ? `${home}/confirmation/${attempt.orderCode}` : `${home}/paiement`);
    } else throw new Refusal('NOT_FOUND');
  }

  try {
    if (request.method === 'POST') {
      if (!sameOrigin(request)) { page(403, labels.cart, notice('DEFAULT'), 'refused'); return; }
      await post(path);
      return;
    }
    if (path === '') { await cartPage(); return; }
    if (path === 'paiement') { await paymentPage(); return; }
    const confirmation = /^confirmation\/([A-Z0-9]{8,32})$/.exec(path);
    if (confirmation && session.authToken) {
      const { orderByCode: order } = await call<{ orderByCode: Order | null }>(`query($c:String!){orderByCode(code:$c){${ORDER}}}`, { c: confirmation[1] }).catch(error => {
        if (error instanceof ApiError && error.code !== 'API_UNAVAILABLE') return { orderByCode: null };
        throw error;
      });
      if (order && !UNPAID.has(order.state)) {
        page(200, labels.confirmed, `<p class="notice notice--info" role="status" data-order="${escape(order.code)}" data-order-state="${escape(order.state)}">${escape(labels.confirmedLine)}</p>
  <p class="cart__ref">${escape(labels.order)} <strong>${escape(order.code)}</strong></p>${lines(order, false)}
  <p class="cart__total"><span>${escape(labels.paid)}</span> <strong data-total="${order.totalWithTax}" data-currency="${escape(order.currencyCode)}">${money(order.totalWithTax)}</strong></p>`, 'order-confirmed');
        return;
      }
      if (order) { page(200, labels.notConfirmed, `<p class="notice notice--attention" data-order="${escape(order.code)}" data-order-state="${escape(order.state)}">${escape(labels.notConfirmedLine)}</p>`, 'order-unpaid'); return; }
    }
    page(404, labels.cart, `<p class="cart__empty">${escape(labels.empty)}</p>`, 'not-found');
  } catch (error) {
    if (error instanceof Refusal) { if (error.code === 'NOT_FOUND') page(404, labels.cart, '', 'not-found'); else await cartPage(409, error.code); return; }
    if (error instanceof ApiError && error.code !== 'API_UNAVAILABLE') { await cartPage(409, error.code); return; }
    throw error;
  }
}
