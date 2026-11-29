import type { Notice, PreviewPayload, RenderBlock, ShopProduct, View } from './types.ts';
import type { ThemeIdentity } from './theme/identity.ts';

/** Combines the private content snapshot with live catalogue data. Pure: no I/O. */
export function buildView(payload: PreviewPayload, products: Map<string, ShopProduct | null>, theme: Pick<ThemeIdentity, 'contentSchemas'>): View {
  const version = payload.version;
  if (payload.state === 'stale' || !version) return { kind: 'stale', payload };
  if (!theme.contentSchemas.includes(version.themeVersion)) return { kind: 'incompatible', payload };
  const references = new Map(payload.references.map(reference => [reference.blockId, reference]));
  const assets = new Map(payload.assets.map(asset => [asset.id, asset]));
  const blocks: RenderBlock[] = version.document.blocks.map(block => {
    if (block.type === 'text') return block;
    const reference = references.get(block.id);
    if (block.type === 'media') {
      const asset = reference?.state === 'present' ? assets.get(block.assetId) : undefined;
      return { type: 'media', id: block.id, alt: block.alt, src: asset?.preview ?? null, width: asset?.width, height: asset?.height };
    }
    if (reference?.state !== 'present') return { type: 'product', id: block.id, status: 'removed' };
    const product = products.get(block.productId);
    return product && product.variants.length
      ? { type: 'product', id: block.id, status: 'available', product }
      : { type: 'product', id: block.id, status: 'unavailable' };
  });
  const notices: Notice[] = [];
  if (payload.lease.state === 'expired') notices.push({ tone: 'attention', code: 'lease-expired',
    text: 'La réservation d’édition a expiré. Ce rendu reste exact pour la version affichée, mais aucune modification ne peut être enregistrée sans nouvelle réservation.' });
  const removed = blocks.filter(block => block.type === 'product' && block.status === 'removed').length +
    blocks.filter(block => block.type === 'media' && !block.src).length;
  if (removed) notices.push({ tone: 'blocked', code: 'reference-missing',
    text: `${removed} référence${removed > 1 ? 's' : ''} supprimée${removed > 1 ? 's' : ''} ou absente${removed > 1 ? 's' : ''} de ce canal : le bloc est remplacé par un avertissement, sans prix. Cette version ne pourra pas être publiée en l’état.` });
  const unavailable = blocks.filter(block => block.type === 'product' && block.status === 'unavailable').length;
  if (unavailable) notices.push({ tone: 'attention', code: 'product-unavailable',
    text: `${unavailable} produit${unavailable > 1 ? 's' : ''} présent${unavailable > 1 ? 's' : ''} au catalogue mais non vendable sur ce marché (désactivé ou sans variante).` });
  if (!version.head) notices.push({ tone: 'info', code: 'not-head',
    text: `Version v${version.version} : une version plus récente existe (v${payload.page.headVersion}).` });
  return { kind: 'page', payload, blocks, notices, currency: payload.channel.defaultCurrencyCode, language: payload.page.languageCode };
}
