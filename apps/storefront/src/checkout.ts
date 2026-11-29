/**
 * Connection points to the S20 checkout (Shop API), prepared for the published storefront (S21c onwards).
 * Nothing here is called by the private preview: a preview never adds to a cart, quotes or reserves stock,
 * and never shows a purchase as successful. The product block only says that purchase is disabled.
 */
export const checkoutDocuments = {
  /** Native Vendure cart, in the market's channel (`vendure-token`) and language. */
  addItem: 'mutation($variantId:ID!,$quantity:Int!){addItemToOrder(productVariantId:$variantId,quantity:$quantity){__typename ... on Order{id code totalWithTax currencyCode} ... on ErrorResult{errorCode message}}}',
  /** S20: server-side quote of the active order for the declared market context; its fingerprint is required to reserve. */
  quote: 'query($context:CheckoutContextInput!){checkoutQuote(context:$context){orderCode currencyCode totalMinor fingerprint calculatedAt}}',
  /** S20: stock reservation for the quoted order; `CHECKOUT_*` codes arrive in `extensions.code`. */
  reserve: 'mutation($context:CheckoutContextInput!,$fingerprint:String!){reserveCheckout(context:$context,fingerprint:$fingerprint){state expiresAt}}',
} as const;

export interface CheckoutContext { currencyCode: string; languageCode: string; countryCode: string }

