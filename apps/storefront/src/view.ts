import type { ArticleDocument, ArticleHeader, Frame, Notice, PageDocument, PreviewPayload, RenderBlock, ShopProduct, SiteMedia, View } from './types.ts';
import type { ThemeIdentity } from './theme/identity.ts';

type Theme = Pick<ThemeIdentity, 'contentSchemas' | 'settingsSchemas' | 'accents' | 'fonts'>;
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;

function mediaBlock(id: string, media: SiteMedia | undefined): Extract<RenderBlock, { type: 'media' }> {
  if (media?.state === 'present' && media.asset) {
    return { type: 'media', id, alt: media.alt ?? '', caption: media.caption || undefined, src: media.asset.preview, width: media.asset.width, height: media.asset.height };
  }
  return { type: 'media', id, alt: '', src: null, state: media?.state === 'untranslated' ? 'untranslated' : 'missing' };
}

/** Navigation, theme settings and logo, each read from its own latest version. Pure. */
function buildFrame(payload: PreviewPayload, theme: Theme, notices: Notice[]): Frame {
  const { site } = payload;
  const media = new Map(site.media.map(item => [item.entryId, item]));
  const items = site.navigation?.items ?? [];
  const broken = items.filter(item => item.state === 'broken').length;
  const untranslated = items.filter(item => item.state === 'untranslated').length;
  const language = site.languageCode.toUpperCase();
  if (broken) notices.push({ tone: 'blocked', code: 'link-broken',
    text: `Navigation : ${plural(broken, 'lien')} vers une page, un article ou un produit absent de ce canal, non ${broken > 1 ? 'affichés' : 'affiché'}. Corrigez la navigation avant publication.` });
  if (untranslated) notices.push({ tone: 'attention', code: 'translation-missing',
    text: `Navigation : ${plural(untranslated, 'lien')} sans traduction ${language}, non ${untranslated > 1 ? 'affichés' : 'affiché'} dans cette langue.` });
  const settings = site.theme;
  let accent = 'encre', font = 'sans';
  if (settings) {
    if (!theme.settingsSchemas.includes(settings.schema) || !theme.accents.includes(settings.accent) || !theme.fonts.includes(settings.font)) {
      notices.push({ tone: 'attention', code: 'theme-settings-unknown', text: `Réglages du thème v${settings.version} inconnus de ce thème : présentation par défaut.` });
    } else { accent = settings.accent; font = settings.font; }
    if (!settings.footer) notices.push({ tone: 'attention', code: 'translation-missing', text: `Pied de page sans traduction ${language}.` });
  }
  const logoMedia = settings?.logoMediaId ? media.get(settings.logoMediaId) : undefined;
  const logo = logoMedia?.state === 'present' && logoMedia.asset
    ? { src: logoMedia.asset.preview, alt: logoMedia.alt ?? '', width: logoMedia.asset.width, height: logoMedia.asset.height } : null;
  if (settings?.logoMediaId && !logo) notices.push({ tone: logoMedia?.state === 'untranslated' ? 'attention' : 'blocked', code: 'media-missing',
    text: logoMedia?.state === 'untranslated' ? `Logo sans texte alternatif ${language} : non affiché.` : 'Logo absent de la médiathèque de ce canal.' });
  const sources: Frame['sources'] = [];
  if (site.navigation) sources.push({ label: 'Navigation', version: site.navigation.version, state: site.navigation.state, digest: site.navigation.contentDigest });
  if (settings) sources.push({ label: 'Réglages du thème', version: settings.version, state: settings.state, digest: settings.contentDigest });
  return {
    links: items.filter(item => item.state === 'ok' && item.label && item.href).map(item => ({ id: item.id, label: item.label!, href: item.href! })),
    accent, font, footer: settings?.footer ?? null, logo, sources,
  };
}

function productBlock(id: string, productId: string, payload: PreviewPayload, products: Map<string, ShopProduct | null>): RenderBlock {
  const reference = payload.references.find(item => item.blockId === id);
  if (reference?.state !== 'present') return { type: 'product', id, status: 'removed' };
  const product = products.get(productId);
  return product && product.variants.length ? { type: 'product', id, status: 'available', product } : { type: 'product', id, status: 'unavailable' };
}

/** Combines the private content snapshot with live catalogue data. Pure: no I/O. */
export function buildView(payload: PreviewPayload, products: Map<string, ShopProduct | null>, theme: Theme): View {
  const version = payload.version;
  if (payload.state === 'stale' || !version) return { kind: 'stale', payload };
  if (!theme.contentSchemas.includes(version.themeVersion)) return { kind: 'incompatible', payload };
  const language = payload.page.languageCode;
  const notices: Notice[] = [];
  let title: string;
  let blocks: RenderBlock[];
  let article: ArticleHeader | null = null;
  if (payload.kind === 'article') {
    const document = version.document as ArticleDocument;
    const translation = document.translations[language];
    if (!translation) return { kind: 'untranslated', payload, available: Object.keys(document.translations) };
    const media = new Map(payload.site.media.map(item => [item.entryId, item]));
    title = translation.title;
    blocks = translation.blocks.map(block => block.type === 'text' ? block
      : block.type === 'media' ? mediaBlock(block.id, media.get(block.mediaId)) : productBlock(block.id, block.productId, payload, products));
    article = { summary: translation.summary, cover: document.coverMediaId ? mediaBlock('cover', media.get(document.coverMediaId)) : null };
    const missing = payload.site.languages.filter(code => !document.translations[code]);
    if (missing.length) notices.push({ tone: 'attention', code: 'translation-missing',
      text: `Article sans traduction ${missing.map(code => code.toUpperCase()).join(', ')} : il ne pourra pas être validé en l’état.` });
  } else {
    const document = version.document as PageDocument;
    const references = new Map(payload.references.map(reference => [reference.blockId, reference]));
    const assets = new Map(payload.assets.map(asset => [asset.id, asset]));
    title = document.title;
    blocks = document.blocks.map(block => {
      if (block.type === 'text') return block;
      if (block.type === 'media') {
        const asset = references.get(block.id)?.state === 'present' ? assets.get(block.assetId) : undefined;
        return { type: 'media', id: block.id, alt: block.alt, src: asset?.preview ?? null, width: asset?.width, height: asset?.height };
      }
      return productBlock(block.id, block.productId, payload, products);
    });
  }
  if (payload.lease.state === 'expired') notices.push({ tone: 'attention', code: 'lease-expired',
    text: 'La réservation d’édition a expiré. Ce rendu reste exact pour la version affichée, mais aucune modification ne peut être enregistrée sans nouvelle réservation.' });
  const all = article?.cover ? [article.cover, ...blocks] : blocks;
  const removed = all.filter(block => (block.type === 'product' && block.status === 'removed') || (block.type === 'media' && !block.src && block.state !== 'untranslated')).length;
  if (removed) notices.push({ tone: 'blocked', code: 'reference-missing',
    text: `${removed} référence${removed > 1 ? 's' : ''} supprimée${removed > 1 ? 's' : ''} ou absente${removed > 1 ? 's' : ''} de ce canal : le bloc est remplacé par un avertissement, sans prix. Cette version ne pourra pas être publiée en l’état.` });
  const untranslatedMedia = all.filter(block => block.type === 'media' && block.state === 'untranslated').length;
  if (untranslatedMedia) notices.push({ tone: 'attention', code: 'translation-missing',
    text: `${plural(untranslatedMedia, 'média')} sans texte alternatif ${language.toUpperCase()} : non ${untranslatedMedia > 1 ? 'affichés' : 'affiché'}.` });
  const unavailable = blocks.filter(block => block.type === 'product' && block.status === 'unavailable').length;
  if (unavailable) notices.push({ tone: 'attention', code: 'product-unavailable',
    text: `${unavailable} produit${unavailable > 1 ? 's' : ''} présent${unavailable > 1 ? 's' : ''} au catalogue mais non vendable sur ce marché (désactivé ou sans variante).` });
  if (!version.head) notices.push({ tone: 'info', code: 'not-head',
    text: `Version v${version.version} : une version plus récente existe (v${payload.page.headVersion}).` });
  const frame = buildFrame(payload, theme, notices);
  return { kind: 'page', payload, title, blocks, notices, currency: payload.channel.defaultCurrencyCode, language, frame, article };
}
