import { escape } from '../html.ts';
import type { ArticleHeader, Frame, RenderBlock, ShopProduct } from '../types.ts';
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

function product(block: { id: string; product: ShopProduct }, language: string, labels: Labels) {
  const { product } = block;
  const image = product.featuredAsset ? `<img class="product__image" src="${escape(product.featuredAsset.preview)}?preset=small" alt="" loading="lazy">` : '';
  const variants = product.variants.map(variant => {
    const state = stock(variant.stockLevel, labels);
    return `<li class="variant" data-sku="${escape(variant.sku)}">
      ${product.variants.length > 1 ? `<span class="variant__name">${escape(variant.name)}</span>` : ''}
      <span class="variant__price" data-price="${variant.priceWithTax}" data-currency="${escape(variant.currencyCode)}">${escape(formatPrice(variant.priceWithTax, variant.currencyCode, language))}</span>
      <span class="variant__stock variant__stock--${state.tone}" data-stock="${escape(variant.stockLevel)}">${escape(state.label)}</span>
    </li>`;
  }).join('');
  return `<article class="product${image ? '' : ' product--text'}" data-block="${escape(block.id)}" data-product="${escape(product.id)}">
    ${image}
    <div class="product__body"><h2 class="product__name">${escape(product.name)}</h2><ul class="product__variants">${variants}</ul>
      <p class="product__cart" data-checkout="preview-disabled">${escape(labels.cartPreview)}</p></div>
  </article>`;
}

function media(block: Extract<RenderBlock, { type: 'media' }>, labels: Labels, preset = 'large') {
  if (!block.src) return `<div class="placeholder" data-block="${escape(block.id)}" data-state="${block.state ?? 'missing'}">${escape(block.state === 'untranslated' ? labels.mediaUntranslated : labels.mediaMissing)}</div>`;
  const caption = block.caption ? `<figcaption>${escape(block.caption)}</figcaption>` : '';
  return `<figure class="media" data-block="${escape(block.id)}"><img src="${escape(block.src)}?preset=${preset}" alt="${escape(block.alt)}"${block.width ? ` width="${block.width}" height="${block.height}"` : ''}>${caption}</figure>`;
}

function header(frame: Frame | undefined, labels: Labels) {
  const brand = frame?.logo
    ? `<img class="shop__logo" src="${escape(frame.logo.src)}?preset=small" alt="${escape(frame.logo.alt)}">`
    : `<span class="shop__brand">${escape(labels.footer)}</span>`;
  const links = frame?.links.length
    ? `<nav class="shop__nav" aria-label="${escape(labels.navigation)}"><ul>${frame.links.map(link => `<li><a href="${escape(link.href)}" data-link="${escape(link.id)}">${escape(link.label)}</a></li>`).join('')}</ul></nav>` : '';
  return `<header class="shop__header">${brand}${links}</header>`;
}

/** Shop rendering of a page or an article. Prices and stock only come from `ShopProduct`, read at request time;
 * navigation, presets and footer come from their own versions (`Frame`), never from the content. */
export function renderContent(title: string, blocks: RenderBlock[], language: string, frame?: Frame, article?: ArticleHeader | null) {
  const labels = labelsFor(language);
  const body = blocks.map(block => {
    switch (block.type) {
      case 'text': return `<section class="text" data-block="${escape(block.id)}">${paragraphs(block.text)}</section>`;
      case 'media': return media(block, labels);
      case 'product': return block.status === 'available'
        ? product(block, language, labels)
        : `<div class="placeholder" data-block="${escape(block.id)}" data-state="${block.status}">${escape(block.status === 'removed' ? labels.removed : labels.unavailable)}</div>`;
    }
  }).join('\n');
  const intro = article ? `<p class="shop__kicker">${escape(labels.blog)}</p>` : '';
  const summary = article?.summary ? `<p class="shop__summary">${escape(article.summary)}</p>` : '';
  const cover = article?.cover ? media(article.cover, labels) : '';
  const classes = `shop shop--accent-${escape(frame?.accent ?? 'encre')} shop--font-${escape(frame?.font ?? 'sans')}`;
  const footer = frame?.footer ? `<footer class="shop__footer" data-footer>${paragraphs(frame.footer)}</footer>` : '';
  return `<main class="${classes}" lang="${escape(language)}"${article ? ' data-kind="article"' : ''}>
  ${header(frame, labels)}
  ${intro}<h1 class="shop__title">${escape(title)}</h1>
  ${summary}${cover}
  ${body}
  ${footer}
</main>`;
}
