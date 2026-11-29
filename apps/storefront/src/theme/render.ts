import { escape } from '../html.ts';
import type { RenderBlock, ShopProduct } from '../types.ts';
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
    <div class="product__body"><h2 class="product__name">${escape(product.name)}</h2><ul class="product__variants">${variants}</ul></div>
  </article>`;
}

/** Shop rendering of a page. Prices and stock only come from `ShopProduct`, read at request time. */
export function renderContent(title: string, blocks: RenderBlock[], language: string) {
  const labels = labelsFor(language);
  const body = blocks.map(block => {
    switch (block.type) {
      case 'text': return `<section class="text" data-block="${escape(block.id)}">${paragraphs(block.text)}</section>`;
      case 'media': return block.src
        ? `<figure class="media" data-block="${escape(block.id)}"><img src="${escape(block.src)}?preset=large" alt="${escape(block.alt)}"${block.width ? ` width="${block.width}" height="${block.height}"` : ''}></figure>`
        : `<div class="placeholder" data-block="${escape(block.id)}" data-state="missing">${escape(labels.mediaMissing)}</div>`;
      case 'product': return block.status === 'available'
        ? product(block, language, labels)
        : `<div class="placeholder" data-block="${escape(block.id)}" data-state="${block.status}">${escape(block.status === 'removed' ? labels.removed : labels.unavailable)}</div>`;
    }
  }).join('\n');
  return `<main class="shop" lang="${escape(language)}">
  <header class="shop__header"><span class="shop__brand">${escape(labels.footer)}</span></header>
  <h1 class="shop__title">${escape(title)}</h1>
  ${body}
</main>`;
}
