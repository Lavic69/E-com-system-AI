import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, ID, Permission, PluginCommonModule, RequestContext, Transaction, VendurePlugin } from '@vendure/core';
import gql from 'graphql-tag';
import { checkoutGuardProcess, checkoutRecordProcess, reservationCurrentChecker, ReserveAtCheckoutStrategy } from './checkout.process';
import { CheckoutReservation } from './checkout-reservation.entity';
import { CHECKOUT_OPTIONS, CheckoutOptions, CheckoutService, DeclaredContext } from './checkout.service';

@Resolver()
export class CheckoutShopResolver {
  constructor(private checkout: CheckoutService) {}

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
  constructor(private checkout: CheckoutService) {}

  @Query()
  @Allow(Permission.ReadOrder)
  checkoutReservations(@Ctx() ctx: RequestContext, @Args() args: { state?: string; orderId?: ID; take?: number }) { return this.checkout.list(ctx, args); }

  @Mutation()
  @Allow(Permission.UpdateOrder)
  expireCheckoutReservations() { return this.checkout.expireDue(); }
}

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
  imports: [PluginCommonModule],
  entities: [CheckoutReservation],
  providers: [CheckoutService, { provide: CHECKOUT_OPTIONS, useFactory: () => CheckoutPlugin.options }],
  configuration: config => {
    config.orderOptions.stockAllocationStrategy = new ReserveAtCheckoutStrategy();
    config.orderOptions.process = [checkoutGuardProcess, ...config.orderOptions.process, checkoutRecordProcess];
    config.paymentOptions.paymentMethodEligibilityCheckers = [...(config.paymentOptions.paymentMethodEligibilityCheckers ?? []), reservationCurrentChecker];
    return config;
  },
  shopApiExtensions: {
    schema: gql`
      ${reservationTypes}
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
      }
      extend type Mutation {
        reserveCheckout(context: CheckoutContextInput!, fingerprint: String!): CheckoutReservation!
      }
    `,
    resolvers: [CheckoutShopResolver],
  },
  adminApiExtensions: {
    schema: gql`
      ${reservationTypes}
      extend type Query { checkoutReservations(state: String, orderId: ID, take: Int): [CheckoutReservation!]! }
      extend type Mutation { expireCheckoutReservations: Int! }
    `,
    resolvers: [CheckoutAdminResolver],
  },
  compatibility: '3.8.0',
})
export class CheckoutPlugin {
  static options: CheckoutOptions = { reservationTtlMs: 15 * 60_000, sweepIntervalMs: 30_000 };
  static init(options: Partial<CheckoutOptions> = {}) {
    CheckoutPlugin.options = { ...CheckoutPlugin.options, ...options };
    return CheckoutPlugin;
  }
}
