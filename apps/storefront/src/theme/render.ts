import { escape } from '../html.ts';
import type { ArticleHeader, Frame, LayoutNode, RenderBlock, ShopProduct } from '../types.ts';
import { renderLayout } from './code.ts';
import { labelsFor, type Labels } from './labels.ts';

/** Vendure stores amounts as integers in minor units. */
export function formatPrice(minor: number, currency: string, language: string) {
  return new Intl.NumberFormat(language, { style: 'currency', currency }).format(minor / 100);
}

function stock(level: string, labels: Labels) {
  if (level === 'OUT_OF_STOCK') return { label: labels.outOfStock, tone: 'out' };
  if (level === 'LOW_STOCK') return { label: labels.lowStock, tone: 'low' };
  return { label: labels.inStock, tone: 'in' };
}

function paragraphs(text: string) {
  return text.split(/\n{2,}/).map(part => `<p>${escape(part).replaceAll('\n', '<br>')}</p>`).join('');
}

/** `action`: address the buy form posts to, on the published shop whose purchase path is connected. */
export type CheckoutState = 'preview-disabled' | 'not-connected' | { action: string };

function product(block: { id: string; product: ShopProduct }, language: string, labels: Labels, checkout: CheckoutState) {
  const { product } = block;
  const image = product.featuredAsset ? `<img class="product__image" src="${escape(product.featuredAsset.preview)}?preset=small" alt="" loading="lazy">` : '';
  const variants = product.variants.map(variant => {
    const state = stock(variant.stockLevel, labels);
    return `<li class="variant" data-sku="${escape(variant.sku)}">
      ${product.variants.length > 1 ? `<span class="variant__name">${escape(variant.name)}</span>` : ''}
      <span class="variant__price" data-price="${variant.priceWithTax}" data-currency="${escape(variant.currencyCode)}">${escape(formatPrice(variant.priceWithTax, variant.currencyCode, language))}</span>
      <span class="variant__stock variant__stock--${state.tone}" data-stock="${escape(variant.stockLevel)}">${escape(state.label)}</span>
      ${typeof checkout === 'object' && variant.stockLevel !== 'OUT_OF_STOCK' ? `<form class="variant__buy" method="post" action="${escape(checkout.action)}"><input type="hidden" name="variant" value="${escape(variant.id)}"><button class="button" type="submit">${escape(labels.addToCart)}</button></form>` : ''}
    </li>`;
  }).join('');
  return `<article class="product${image ? '' : ' product--text'}" data-block="${escape(block.id)}" data-product="${escape(product.id)}">
    ${image}
    <div class="product__body"><h2 class="product__name">${escape(product.name)}</h2><ul class="product__variants">${variants}</ul>
      ${typeof checkout === 'object' ? '<span data-checkout="connected" hidden></span>' : `<p class="product__cart" data-checkout="${checkout}">${escape(checkout === 'not-connected' ? labels.cartPending : labels.cartPreview)}</p>`}</div>
  </article>`;
}

function media(block: Extract<RenderBlock, { type: 'media' }>, labels: Labels, preset = 'large') {
  if (!block.src) return `<div class="placeholder" data-block="${escape(block.id)}" data-state="${block.state ?? 'missing'}">${escape(block.state === 'untranslated' ? labels.mediaUntranslated : labels.mediaMissing)}</div>`;
  const caption = block.caption ? `<figcaption>${escape(block.caption)}</figcaption>` : '';
  return `<figure class="media" data-block="${escape(block.id)}"><img src="${escape(block.src)}?preset=${preset}" alt="${escape(block.alt)}"${block.width ? ` width="${block.width}" height="${block.height}"` : ''}>${caption}</figure>`;
}

function header(frame: Frame | undefined, labels: Labels) {
  const mark = frame?.logo
    ? `<img class="shop__logo" src="${escape(frame.logo.src)}?preset=small" alt="${escape(frame.logo.alt)}">`
    : `<span class="shop__brand">${escape(labels.footer)}</span>`;
  const brand = frame?.home ? `<a class="shop__home" href="${escape(frame.home)}"${frame.logo ? '' : ` aria-label="${escape(labels.home)}"`}>${mark}</a>` : mark;
  const languages = frame?.languages && frame.languages.length > 1
    ? `<nav class="shop__languages" aria-label="${escape(labels.languages)}"><ul>${frame.languages.map(item => `<li><a href="${escape(item.href)}" lang="${escape(item.code)}"${item.current ? ' aria-current="true"' : ''}>${escape(item.code.toUpperCase())}</a></li>`).join('')}</ul></nav>` : '';
  const links = frame?.links.length
    ? `<nav class="shop__nav" aria-label="${escape(labels.navigation)}"><ul>${frame.links.map(link => `<li><a href="${escape(link.href)}" data-link="${escape(link.id)}">${escape(link.label)}</a></li>`).join('')}</ul></nav>` : '';
  return `<header class="shop__header">${brand}${links}${languages}</header>`;
}

/** Shop rendering of a page or an article. Prices and stock only come from `ShopProduct`, read at request time;
 * navigation, presets and footer come from their own versions (`Frame`), never from the content.
 * `layout`: validated layout tree of an approved theme code build; it only places the three parts rendered here. */
export function renderContent(title: string, blocks: RenderBlock[], language: string, frame?: Frame, article?: ArticleHeader | null, checkout: CheckoutState = 'preview-disabled', layout?: LayoutNode[]) {
  const labels = labelsFor(language);
  const body = blocks.map(block => {
    switch (block.type) {
      case 'text': return `<section class="text" data-block="${escape(block.id)}">${paragraphs(block.text)}</section>`;
      case 'media': return media(block, labels);
      case 'links': return `<section class="links" data-block="${escape(block.id)}"><h2>${escape(block.heading)}</h2><ul>${block.items.map(item => `<li><a href="${escape(item.href)}">${escape(item.label)}</a></li>`).join('')}</ul></section>`;
      case 'product': return block.status === 'available'
        ? product(block, language, labels, checkout)
        : `<div class="placeholder" data-block="${escape(block.id)}" data-state="${block.status}">${escape(block.status === 'removed' ? labels.removed : labels.unavailable)}</div>`;
    }
  }).join('\n');
  const intro = article ? `<p class="shop__kicker">${escape(labels.blog)}</p>` : '';
  const summary = article?.summary ? `<p class="shop__summary">${escape(article.summary)}</p>` : '';
  const cover = article?.cover ? media(article.cover, labels) : '';
  const classes = `shop shop--accent-${escape(frame?.accent ?? 'encre')} shop--font-${escape(frame?.font ?? 'sans')}`;
  const footer = frame?.footer ? `<footer class="shop__footer" data-footer>${paragraphs(frame.footer)}</footer>` : '';
  const content = `${intro}<h1 class="shop__title">${escape(title)}</h1>
  ${summary}${cover}
  ${body}`;
  return `<main class="${classes}" lang="${escape(language)}"${article ? ' data-kind="article"' : ''}>
  ${layout ? renderLayout(layout, { header: header(frame, labels), content, footer }) : `${header(frame, labels)}
  ${content}
  ${footer}`}
</main>`;
}
