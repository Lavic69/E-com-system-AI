import { Controller, Post, Req, Res } from '@nestjs/common';
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, ID, Permission, PluginCommonModule, RequestContext, Transaction, VendurePlugin } from '@vendure/core';
import gql from 'graphql-tag';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { OperationsPlugin } from '../operations/operations.plugin';
import { CheckoutNotification } from './checkout-notification.entity';
import { checkoutGuardProcess, checkoutRecordProcess, providerPaymentHandler, reservationCurrentChecker, ReserveAtCheckoutStrategy } from './checkout.process';
import { CheckoutReservation } from './checkout-reservation.entity';
import { CheckoutPaymentAttempt } from './payment-attempt.entity';
import { CheckoutPaymentService } from './payment.service';
import { CHECKOUT_OPTIONS, CheckoutOptions, CheckoutService, DeclaredContext } from './checkout.service';

@Resolver()
export class CheckoutShopResolver {
  constructor(private checkout: CheckoutService, private payments: CheckoutPaymentService) {}

  @Query()
  @Allow(Permission.Owner)
  activeCheckoutPayment(@Ctx() ctx: RequestContext) { return this.payments.activeAttempt(ctx); }

  // Sans @Transaction : la tentative est validée en base avant l'appel du prestataire, hors de tout verrou.
  @Mutation()
  @Allow(Permission.Owner)
  payCheckout(@Ctx() ctx: RequestContext, @Args() args: { fingerprint: string; method: string; instrument: string }) { return this.payments.pay(ctx, args); }

  @Mutation()
  @Allow(Permission.Owner)
  cancelCheckoutPayment(@Ctx() ctx: RequestContext) { return this.payments.cancelActive(ctx); }

  @Query()
  @Allow(Permission.Owner)
  checkoutQuote(@Ctx() ctx: RequestContext, @Args() args: { context: DeclaredContext }) { return this.checkout.quote(ctx, args.context); }

  @Query()
  @Allow(Permission.Owner)
  activeCheckoutReservation(@Ctx() ctx: RequestContext) { return this.checkout.activeReservation(ctx); }

  @Mutation()
  @Transaction()
  @Allow(Permission.Owner)
  reserveCheckout(@Ctx() ctx: RequestContext, @Args() args: { context: DeclaredContext; fingerprint: string }) {
    return this.checkout.reserve(ctx, args.context, args.fingerprint);
  }
}

@Resolver()
export class CheckoutAdminResolver {
  constructor(private checkout: CheckoutService, private payments: CheckoutPaymentService) {}

  @Query()
  @Allow(Permission.ReadOrder)
  checkoutOrders(@Ctx() ctx: RequestContext, @Args() args: { take?: number }) { return this.payments.adminOrders(ctx, args); }

  @Mutation()
  @Allow(Permission.UpdateOrder)
  cancelCheckoutPayment(@Ctx() ctx: RequestContext, @Args() args: { attemptId: ID }) { return this.payments.cancelFromAdmin(ctx, args.attemptId); }

  @Mutation()
  @Allow(Permission.UpdateOrder)
  runCheckoutMaintenance() { return this.payments.maintain(); }

  @Query()
  @Allow(Permission.ReadOrder)
  checkoutReservations(@Ctx() ctx: RequestContext, @Args() args: { state?: string; orderId?: ID; take?: number }) { return this.checkout.list(ctx, args); }

  @Mutation()
  @Allow(Permission.UpdateOrder)
  expireCheckoutReservations() { return this.checkout.expireDue(); }
}

export const WEBHOOK_ROUTE = 'checkout/payment-webhook';
const WEBHOOK_LIMIT = 65_536;

/**
 * Le webhook est signé sur ses octets : le corps brut est lu ici, avant l'analyseur JSON commun,
 * qui est ensuite neutralisé pour cette seule route.
 */
function rawWebhookBody(req: IncomingMessage & { rawBody?: Buffer; body?: unknown; _body?: boolean }, res: ServerResponse, next: (error?: unknown) => void) {
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > WEBHOOK_LIMIT) { res.writeHead(413).end(); req.destroy(); return; }
    chunks.push(chunk);
  });
  req.on('end', () => { if (size <= WEBHOOK_LIMIT) { Object.assign(req, { rawBody: Buffer.concat(chunks), body: {}, _body: true }); next(); } });
  req.on('error', next);
}

/** Point d'entrée du prestataire. Aucune session : l'authenticité vient de la seule signature. */
@Controller(WEBHOOK_ROUTE)
export class CheckoutWebhookController {
  constructor(private payments: CheckoutPaymentService) {}

  @Post()
  async receive(@Req() req: IncomingMessage & { rawBody?: Buffer }, @Res() res: ServerResponse) {
    let outcome: { http: number; status: string };
    try { outcome = req.rawBody ? await this.payments.receiveWebhook(req.rawBody, req.headers) : { http: 400, status: 'unreadable' }; }
    // Erreur interne : le prestataire renverra, et la réception dédupliquée rendra ce renvoi sans danger.
    catch { outcome = { http: 500, status: 'retry' }; }
    res.writeHead(outcome.http, { 'content-type': 'application/json' }).end(JSON.stringify({ status: outcome.status }));
  }
}

const paymentTypes = gql`
  type CheckoutPaymentAttempt {
    id: ID! orderId: ID! orderCode: String! state: String! amountMinor: Int! currencyCode: String! methodCode: String!
    "Contradiction à traiter par une personne ; aucune confirmation automatique tant qu'elle subsiste."
    incident: String
    errorCode: String providerPaymentId: String vendurePaymentId: ID
    createdAt: DateTime! updatedAt: DateTime! submittedAt: DateTime observedAt: DateTime!
  }
`;

const reservationTypes = gql`
  type CheckoutReservationAllocation { allocationId: ID! stockLocationId: ID! quantity: Int! }
  type CheckoutReservationLine { orderLineId: ID! productVariantId: ID! quantity: Int! allocations: [CheckoutReservationAllocation!]! }
  type CheckoutReservation {
    id: ID! orderId: ID! orderCode: String! state: String! fingerprint: String! currencyCode: String! totalMinor: Int!
    lines: [CheckoutReservationLine!]! createdAt: DateTime! expiresAt: DateTime! resolvedAt: DateTime resolution: String
    "Faux si la commande a changé depuis la retenue : recalculer le devis avant tout paiement. Renseigné pour la commande active."
    quoteCurrent: Boolean
  }
`;

@VendurePlugin({
  imports: [PluginCommonModule, OperationsPlugin],
  entities: [CheckoutReservation, CheckoutPaymentAttempt, CheckoutNotification],
  providers: [CheckoutService, CheckoutPaymentService, { provide: CHECKOUT_OPTIONS, useFactory: () => CheckoutPlugin.options }],
  controllers: [CheckoutWebhookController],
  configuration: config => {
    config.orderOptions.stockAllocationStrategy = new ReserveAtCheckoutStrategy();
    config.orderOptions.process = [checkoutGuardProcess, ...config.orderOptions.process, checkoutRecordProcess];
    config.paymentOptions.paymentMethodEligibilityCheckers = [...(config.paymentOptions.paymentMethodEligibilityCheckers ?? []), reservationCurrentChecker];
    config.paymentOptions.paymentMethodHandlers = [...(config.paymentOptions.paymentMethodHandlers ?? []), providerPaymentHandler];
    config.apiOptions.middleware = [...(config.apiOptions.middleware ?? []), { route: `/${WEBHOOK_ROUTE}`, handler: rawWebhookBody, beforeListen: true }];
    return config;
  },
  shopApiExtensions: {
    schema: gql`
      ${reservationTypes}
      ${paymentTypes}
      input CheckoutContextInput { currencyCode: String! languageCode: String! countryCode: String! }
      type CheckoutQuoteLine {
        orderLineId: ID! productVariantId: ID! sku: String! quantity: Int!
        unitNetMinor: Int! unitTotalMinor: Int! netMinor: Int! taxMinor: Int! totalMinor: Int! taxRate: Float!
      }
      type CheckoutQuoteShipping { shippingMethodId: ID! netMinor: Int! taxMinor: Int! totalMinor: Int! }
      type CheckoutQuote {
        orderId: ID! orderCode: String! orderState: String! marketId: String! channelId: ID!
        languageCode: String! currencyCode: String! shippingCountryCode: String!
        lines: [CheckoutQuoteLine!]! shipping: [CheckoutQuoteShipping!]!
        netMinor: Int! taxMinor: Int! totalMinor: Int! scale: Int! fingerprint: String! calculatedAt: DateTime!
      }
      extend type Query {
        checkoutQuote(context: CheckoutContextInput!): CheckoutQuote!
        activeCheckoutReservation: CheckoutReservation
        "Dernière tentative de paiement de la commande active, pour suivre un paiement en attente ou incertain."
        activeCheckoutPayment: CheckoutPaymentAttempt
      }
      extend type Mutation {
        reserveCheckout(context: CheckoutContextInput!, fingerprint: String!): CheckoutReservation!
        """
        Règle la commande réservée. \`fingerprint\` est celle de la retenue en cours. Rappeler avec le même
        instrument reprend la tentative ouverte sans second débit. L'état rendu peut être \`settled\`,
        \`declined\`, \`pending\` ou \`unknown\` : seul l'état de la commande confirme l'achat.
        """
        payCheckout(fingerprint: String!, method: String!, instrument: String!): CheckoutPaymentAttempt!
        cancelCheckoutPayment: CheckoutPaymentAttempt!
      }
    `,
    resolvers: [CheckoutShopResolver],
  },
  adminApiExtensions: {
    schema: gql`
      ${reservationTypes}
      ${paymentTypes}
      type CheckoutConfirmation {
        id: ID! state: String! attempts: Int! dispatchedAt: DateTime sentAt: DateTime evidenceRef: String errorCode: String
      }
      type CheckoutOrderSummary {
        orderId: ID! orderCode: String! orderState: String! totalMinor: Int! currencyCode: String! customerEmail: String
        orderPlacedAt: DateTime
        "Environnement du prestataire de paiement : simulation tant qu'aucun fournisseur réel n'est raccordé."
        environment: String
        reservation: CheckoutReservation attempts: [CheckoutPaymentAttempt!]! confirmation: CheckoutConfirmation
      }
      type CheckoutMaintenance { reconciled: Int! expired: Int! notified: Int! }
      extend type Query {
        checkoutReservations(state: String, orderId: ID, take: Int): [CheckoutReservation!]!
        "Commandes du canal passées par le paiement, les plus récemment mises à jour d'abord."
        checkoutOrders(take: Int): [CheckoutOrderSummary!]!
      }
      extend type Mutation {
        expireCheckoutReservations: Int!
        cancelCheckoutPayment(attemptId: ID!): CheckoutPaymentAttempt!
        "Rapproche les paiements sans issue, libère les retenues échues et remet les confirmations en attente."
        runCheckoutMaintenance: CheckoutMaintenance!
      }
    `,
    resolvers: [CheckoutAdminResolver],
  },
  dashboard: '../../../../dashboard/src/extensions/checkout/index.tsx',
  compatibility: '3.8.0',
})
export class CheckoutPlugin {
  static options: CheckoutOptions = { reservationTtlMs: 15 * 60_000, sweepIntervalMs: 30_000 };
  static init(options: Partial<CheckoutOptions> = {}) {
    CheckoutPlugin.options = { ...CheckoutPlugin.options, ...options };
    return CheckoutPlugin;
  }
}
