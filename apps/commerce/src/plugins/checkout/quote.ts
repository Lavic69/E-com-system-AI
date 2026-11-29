import { Order } from '@vendure/core';
import { createHash } from 'node:crypto';

export const SUPPORTED_CURRENCIES = ['EUR', 'USD'];
const ADDRESS_FIELDS = ['fullName', 'company', 'streetLine1', 'streetLine2', 'city', 'province', 'postalCode', 'countryCode', 'phoneNumber'] as const;

export interface CheckoutQuote {
  orderId: string; orderCode: string; orderState: string;
  marketId: string; channelId: string; languageCode: string; currencyCode: string;
  shippingCountryCode: string;
  lines: Array<{
    orderLineId: string; productVariantId: string; sku: string; quantity: number;
    unitNetMinor: number; unitTotalMinor: number; netMinor: number; taxMinor: number; totalMinor: number; taxRate: number;
  }>;
  shipping: Array<{ shippingMethodId: string; netMinor: number; taxMinor: number; totalMinor: number }>;
  netMinor: number; taxMinor: number; totalMinor: number; scale: number;
  fingerprint: string; calculatedAt: Date;
}

const address = (value: Record<string, unknown> | undefined) => ADDRESS_FIELDS.map(field => String(value?.[field] ?? ''));
const byId = <T extends { id: unknown }>(items: T[]) => [...items].sort((a, b) => String(a.id).localeCompare(String(b.id), 'en', { numeric: true }));

/**
 * Empreinte de ce que l'acheteur confirme : lignes, adresses, livraison et totaux du moteur.
 * Elle ne dépend ni de l'heure ni de l'ordre de lecture ; tout changement de ces valeurs la modifie.
 */
export function orderFingerprint(order: Order, channelId: string): string {
  const content = [
    'checkout-quote-v1', String(order.id), String(channelId), order.currencyCode,
    byId(order.lines).map(line => [String(line.id), String(line.productVariantId), line.quantity,
      line.unitPrice, line.unitPriceWithTax, line.proratedLinePrice, line.proratedLinePriceWithTax, line.taxRate]),
    byId(order.shippingLines ?? []).map(line => [String(line.shippingMethodId), line.discountedPrice, line.discountedPriceWithTax]),
    address(order.shippingAddress), address(order.billingAddress),
    [...(order.couponCodes ?? [])].sort(),
    order.total, order.totalWithTax,
  ];
  return `sha256:${createHash('sha256').update(JSON.stringify(content)).digest('hex')}`;
}

export function buildQuote(order: Order, channelId: string, languageCode: string): CheckoutQuote {
  return {
    orderId: String(order.id), orderCode: order.code, orderState: order.state,
    marketId: `vendure-channel:${channelId}`, channelId: String(channelId), languageCode, currencyCode: order.currencyCode,
    shippingCountryCode: String(order.shippingAddress?.countryCode ?? ''),
    lines: byId(order.lines).map(line => ({
      orderLineId: String(line.id), productVariantId: String(line.productVariantId), sku: line.productVariant?.sku ?? '',
      quantity: line.quantity, unitNetMinor: line.unitPrice, unitTotalMinor: line.unitPriceWithTax,
      netMinor: line.proratedLinePrice, taxMinor: line.proratedLinePriceWithTax - line.proratedLinePrice,
      totalMinor: line.proratedLinePriceWithTax, taxRate: line.taxRate,
    })),
    shipping: byId(order.shippingLines ?? []).map(line => ({
      shippingMethodId: String(line.shippingMethodId), netMinor: line.discountedPrice,
      taxMinor: line.discountedPriceWithTax - line.discountedPrice, totalMinor: line.discountedPriceWithTax,
    })),
    // Totaux du moteur, jamais recomposés à partir de prix unitaires arrondis.
    netMinor: order.total, taxMinor: order.totalWithTax - order.total, totalMinor: order.totalWithTax, scale: 2,
    fingerprint: orderFingerprint(order, channelId), calculatedAt: new Date(),
  };
}
