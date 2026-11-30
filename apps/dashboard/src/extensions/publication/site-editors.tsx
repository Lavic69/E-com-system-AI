import { api, Button, Input, Textarea } from '@vendure/dashboard';
import { useQuery } from '@tanstack/react-query';
import type { PageSummary } from '../content/types';
import {
  accents, ArticleBlock, ArticleDocument, fonts, MediaDocument, NavigationDocument, NavItem, NavTarget, SiteDocument, SiteEntry, SiteKind, ThemeDocument,
} from './site-types';

const upper = (code: string) => code.toUpperCase();

/** Pages of the channel (S11) and entries of a kind, for link pickers: references only, never copies. */
function usePages(channelId: string) {
  return useQuery({ queryKey: ['site-pages', channelId], retry: false, staleTime: 30000,
    queryFn: () => api.query<{ contentPages: { items: PageSummary[] } }>('query{contentPages(take:100){items{id slug title languageCode}}}').then(data => data.contentPages.items) });
}
export function useEntries(channelId: string, kind: SiteKind) {
  return useQuery({ queryKey: ['site-entries-pick', channelId, kind], retry: false, staleTime: 30000,
    queryFn: () => api.query<{ siteEntries: { items: SiteEntry[] } }>('query($k:String!){siteEntries(kind:$k,take:100){items{id handle title}}}', { k: kind }).then(data => data.siteEntries.items) });
}

function Choice({ label, value, onChange, options, empty }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[]; empty: string }) {
  return <label>{label}
    <select className="site-select" value={value} onChange={event => onChange(event.target.value)}>
      <option value="">{empty}</option>
      {value && !options.some(option => option.value === value) && <option value={value}>#{value} (introuvable dans ce canal)</option>}
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>;
}

function MediaChoice({ channelId, label, value, onChange }: { channelId: string; label: string; value: string | null; onChange: (value: string | null) => void }) {
  const media = useEntries(channelId, 'media');
  return <Choice label={label} value={value ?? ''} onChange={next => onChange(next || null)} empty="Aucun média"
    options={(media.data ?? []).map(item => ({ value: item.id, label: `${item.title} · ${item.handle}` }))} />;
}

function NavigationEditor({ value, onChange, languages, channelId }: { value: NavigationDocument; onChange: (value: NavigationDocument) => void; languages: string[]; channelId: string }) {
  const pages = usePages(channelId);
  const articles = useEntries(channelId, 'article');
  const update = (index: number, item: NavItem) => onChange({ items: value.items.map((old, i) => i === index ? item : old) });
  const move = (index: number, offset: number) => { const items = [...value.items]; [items[index], items[index + offset]] = [items[index + offset], items[index]]; onChange({ items }); };
  const retarget = (item: NavItem, type: NavTarget['type']): NavTarget => type === 'page' ? { type, pages: Object.fromEntries(languages.map(code => [code, ''])) }
    : type === 'article' ? { type, entryId: '' } : { type, productId: '' };
  return <>
    {value.items.map((item, index) => <fieldset className="site-block" key={item.id}>
      <legend>Lien {index + 1}</legend>
      <div className="site-languages">{languages.map(code => <label key={code}>Libellé {upper(code)}
        <Input value={item.labels[code] ?? ''} maxLength={60} onChange={event => update(index, { ...item, labels: { ...item.labels, [code]: event.target.value } })} /></label>)}</div>
      <label>Destination
        <select className="site-select" value={item.target.type} onChange={event => update(index, { ...item, target: retarget(item, event.target.value as NavTarget['type']) })}>
          <option value="page">Page</option><option value="article">Article du blog</option><option value="product">Produit</option>
        </select>
      </label>
      {item.target.type === 'page' && <div className="site-languages">{languages.map(code => <Choice key={code} label={`Page ${upper(code)}`} empty="Aucune page dans cette langue"
        value={(item.target as { pages: Record<string, string> }).pages[code] ?? ''}
        onChange={page => update(index, { ...item, target: { type: 'page', pages: { ...(item.target as { pages: Record<string, string> }).pages, [code]: page } } })}
        options={(pages.data ?? []).filter(page => page.languageCode === code).map(page => ({ value: page.id, label: `${page.title} · /${page.slug}` }))} />)}</div>}
      {item.target.type === 'article' && <Choice label="Article" empty="Choisir un article" value={item.target.entryId}
        onChange={entryId => update(index, { ...item, target: { type: 'article', entryId } })}
        options={(articles.data ?? []).map(article => ({ value: article.id, label: article.title }))} />}
      {item.target.type === 'product' && <label>Identifiant du produit
        <Input inputMode="numeric" value={item.target.productId} onChange={event => update(index, { ...item, target: { type: 'product', productId: event.target.value.trim() } })} />
        <span className="site-note">Le lien suit le produit du catalogue ; son nom et son adresse ne sont pas copiés.</span></label>}
      <div className="site-actions">
        <Button type="button" variant="outline" disabled={index === 0} aria-label={`Monter le lien ${index + 1}`} onClick={() => move(index, -1)}>Monter</Button>
        <Button type="button" variant="outline" disabled={index === value.items.length - 1} aria-label={`Descendre le lien ${index + 1}`} onClick={() => move(index, 1)}>Descendre</Button>
        <Button type="button" variant="ghost" aria-label={`Retirer le lien ${index + 1}`} onClick={() => onChange({ items: value.items.filter((_, i) => i !== index) })}>Retirer</Button>
      </div>
    </fieldset>)}
    {!value.items.length && <p className="site-note">Aucun lien. Ajoutez le premier lien de la navigation.</p>}
    <div className="site-actions"><Button type="button" variant="outline" disabled={value.items.length >= 20}
      onClick={() => onChange({ items: [...value.items, { id: crypto.randomUUID().slice(0, 8), labels: Object.fromEntries(languages.map(code => [code, ''])), target: retarget({} as NavItem, 'page') }] })}>Ajouter un lien</Button></div>
  </>;
}

function ArticleEditor({ value, onChange, languages, channelId }: { value: ArticleDocument; onChange: (value: ArticleDocument) => void; languages: string[]; channelId: string }) {
  const media = useEntries(channelId, 'media');
  const setTranslation = (code: string, patch: Partial<ArticleDocument['translations'][string]>) =>
    onChange({ ...value, translations: { ...value.translations, [code]: { ...value.translations[code], ...patch } } });
  const setBlock = (code: string, index: number, block: ArticleBlock) => setTranslation(code, { blocks: value.translations[code].blocks.map((old, i) => i === index ? block : old) });
  const add = (code: string, type: ArticleBlock['type']) => {
    const id = crypto.randomUUID().slice(0, 8);
    const block: ArticleBlock = type === 'text' ? { id, type, text: '' } : type === 'media' ? { id, type, mediaId: '' } : { id, type, productId: '' };
    setTranslation(code, { blocks: [...value.translations[code].blocks, block] });
  };
  return <>
    <MediaChoice channelId={channelId} label="Image de couverture" value={value.coverMediaId} onChange={coverMediaId => onChange({ ...value, coverMediaId })} />
    {languages.map(code => {
      const translation = value.translations[code];
      return <fieldset className="site-block" key={code}>
        <legend>Version {upper(code)}</legend>
        <p className="site-note">Laissez cette langue vide si l’article n’y est pas encore traduit : le manque sera signalé.</p>
        <label>Titre ({upper(code)})<Input value={translation.title} maxLength={160} onChange={event => setTranslation(code, { title: event.target.value })} /></label>
        <label>Adresse ({upper(code)})<Input value={translation.slug} maxLength={160} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="carafe-soufflee" onChange={event => setTranslation(code, { slug: event.target.value })} />
          <span className="site-note">Lettres minuscules, chiffres et tirets : /{code}/blog/{translation.slug || 'adresse'}</span></label>
        <label>Chapô ({upper(code)})<Textarea value={translation.summary} maxLength={400} rows={2} onChange={event => setTranslation(code, { summary: event.target.value })} /></label>
        {translation.blocks.map((block, index) => <div className="site-subblock" key={block.id}>
          <strong>{index + 1}. {block.type === 'text' ? 'Texte' : block.type === 'media' ? 'Média' : 'Produit'}</strong>
          {block.type === 'text' && <label>Texte du bloc {index + 1} ({upper(code)})<Textarea value={block.text} rows={4} maxLength={20000} onChange={event => setBlock(code, index, { ...block, text: event.target.value })} /></label>}
          {block.type === 'media' && <Choice label={`Média du bloc ${index + 1}`} empty="Choisir un média" value={block.mediaId} onChange={mediaId => setBlock(code, index, { ...block, mediaId })}
            options={(media.data ?? []).map(item => ({ value: item.id, label: `${item.title} · ${item.handle}` }))} />}
          {block.type === 'product' && <label>Identifiant du produit<Input inputMode="numeric" value={block.productId} onChange={event => setBlock(code, index, { ...block, productId: event.target.value.trim() })} /></label>}
          <Button type="button" variant="ghost" aria-label={`Retirer le bloc ${index + 1} (${upper(code)})`} onClick={() => setTranslation(code, { blocks: translation.blocks.filter((_, i) => i !== index) })}>Retirer</Button>
        </div>)}
        <div className="site-actions">
          <Button type="button" variant="outline" onClick={() => add(code, 'text')}>Ajouter un texte</Button>
          <Button type="button" variant="outline" onClick={() => add(code, 'media')}>Ajouter un média</Button>
          <Button type="button" variant="outline" onClick={() => add(code, 'product')}>Ajouter un produit</Button>
        </div>
      </fieldset>;
    })}
  </>;
}

interface AssetSummary { id: string; name: string; preview: string; mimeType: string }
function MediaEditor({ value, onChange, languages, channelId }: { value: MediaDocument; onChange: (value: MediaDocument) => void; languages: string[]; channelId: string }) {
  const assets = useQuery({ queryKey: ['site-assets', channelId], retry: false,
    queryFn: () => api.query<{ assets: { items: AssetSummary[] } }>('query{assets(options:{take:60,sort:{createdAt:DESC},filter:{mimeType:{contains:"image"}}}){items{id name preview mimeType}}}').then(data => data.assets.items) });
  return <>
    <fieldset className="site-block"><legend>Image de la bibliothèque</legend>
      {assets.isPending ? <p role="status">Chargement des images…</p> : assets.isError ? <p role="alert" className="site-error">Bibliothèque indisponible.</p>
        : !assets.data.length ? <p className="site-note">Aucune image dans ce canal. Ajoutez-en dans <a href="/dashboard/assets">Ressources</a>.</p>
          : <div className="site-assets" role="radiogroup" aria-label="Image">{assets.data.map(asset => <label key={asset.id} className="site-asset">
            <input type="radio" name="asset" value={asset.id} checked={value.assetId === asset.id} onChange={() => onChange({ ...value, assetId: asset.id })} />
            <img src={`${asset.preview}?preset=thumb`} alt="" loading="lazy" /><span>{asset.name}</span></label>)}</div>}
      {value.assetId && !assets.data?.some(asset => asset.id === value.assetId) && !assets.isPending && <p className="site-error">L’image #{value.assetId} n’apparaît plus dans la bibliothèque de ce canal.</p>}
    </fieldset>
    {languages.map(code => <fieldset className="site-block" key={code}><legend>Textes {upper(code)}</legend>
      <label>Texte alternatif ({upper(code)})<Input value={value.translations[code]?.alt ?? ''} maxLength={500} onChange={event => onChange({ ...value, translations: { ...value.translations, [code]: { ...value.translations[code], alt: event.target.value } } })} />
        <span className="site-note">Décrit l’image pour les lecteurs d’écran.</span></label>
      <label>Légende ({upper(code)}, facultative)<Input value={value.translations[code]?.caption ?? ''} maxLength={500} onChange={event => onChange({ ...value, translations: { ...value.translations, [code]: { ...value.translations[code], caption: event.target.value } } })} /></label>
    </fieldset>)}
  </>;
}

function ThemeEditor({ value, onChange, languages, channelId }: { value: ThemeDocument; onChange: (value: ThemeDocument) => void; languages: string[]; channelId: string }) {
  return <>
    <fieldset className="site-block"><legend>Couleur d’accent</legend><div className="site-swatches" role="radiogroup" aria-label="Couleur d’accent">
      {accents.map(accent => <label key={accent.value} className="site-swatch"><input type="radio" name="accent" value={accent.value} checked={value.accent === accent.value} onChange={() => onChange({ ...value, accent: accent.value })} />
        <span className="site-swatch-color" style={{ background: accent.color }} aria-hidden="true" />{accent.label}</label>)}
    </div><p className="site-note">Teintes du thème, contrastées sur fond clair. Le thème ne reçoit aucune couleur libre.</p></fieldset>
    <fieldset className="site-block"><legend>Typographie</legend><div className="site-swatches" role="radiogroup" aria-label="Typographie">
      {fonts.map(font => <label key={font.value} className="site-swatch"><input type="radio" name="font" value={font.value} checked={value.font === font.value} onChange={() => onChange({ ...value, font: font.value })} />{font.label}</label>)}
    </div></fieldset>
    <MediaChoice channelId={channelId} label="Logo" value={value.logoMediaId} onChange={logoMediaId => onChange({ ...value, logoMediaId })} />
    <div className="site-languages">{languages.map(code => <label key={code}>Pied de page ({upper(code)})
      <Textarea value={value.footer[code] ?? ''} maxLength={300} rows={3} onChange={event => onChange({ ...value, footer: { ...value.footer, [code]: event.target.value } })} /></label>)}</div>
  </>;
}

export function SiteEditor({ kind, value, onChange, languages, channelId, disabled }: {
  kind: SiteKind; value: SiteDocument; onChange: (value: SiteDocument) => void; languages: string[]; channelId: string; disabled: boolean;
}) {
  return <fieldset disabled={disabled} className="site-editor">
    {kind === 'navigation' && <NavigationEditor value={value as NavigationDocument} onChange={onChange} languages={languages} channelId={channelId} />}
    {kind === 'article' && <ArticleEditor value={value as ArticleDocument} onChange={onChange} languages={languages} channelId={channelId} />}
    {kind === 'media' && <MediaEditor value={value as MediaDocument} onChange={onChange} languages={languages} channelId={channelId} />}
    {kind === 'theme' && <ThemeEditor value={value as ThemeDocument} onChange={onChange} languages={languages} channelId={channelId} />}
  </fieldset>;
}

/** Read-only summary of a version, for the history comparison. */
export function SiteSummary({ kind, document }: { kind: SiteKind; document: SiteDocument }) {
  if (kind === 'navigation') return <ol className="site-summary">{(document as NavigationDocument).items.map(item => <li key={item.id}>
    {Object.entries(item.labels).map(([code, label]) => `${upper(code)} « ${label} »`).join(' · ') || 'Sans libellé'}
    <span className="site-note"> → {item.target.type === 'page' ? `pages ${Object.entries(item.target.pages).map(([code, id]) => `${upper(code)} #${id}`).join(', ') || 'aucune'}` : item.target.type === 'article' ? `article #${item.target.entryId}` : `produit #${item.target.productId}`}</span>
  </li>)}{!(document as NavigationDocument).items.length && <li>Aucun lien</li>}</ol>;
  if (kind === 'article') {
    const article = document as ArticleDocument;
    return <div className="site-summary">{article.coverMediaId && <p className="site-note">Couverture : média #{article.coverMediaId}</p>}
      {Object.entries(article.translations).map(([code, item]) => <div key={code}><strong>{upper(code)} · {item.title}</strong><p className="site-note">/{code}/blog/{item.slug} · {item.blocks.length} bloc(s)</p>{item.summary && <p>{item.summary}</p>}</div>)}</div>;
  }
  if (kind === 'media') {
    const media = document as MediaDocument;
    return <div className="site-summary"><p className="site-note">Image #{media.assetId}</p>
      {Object.entries(media.translations).map(([code, item]) => <p key={code}><strong>{upper(code)}</strong> {item.alt}{item.caption ? ` — ${item.caption}` : ''}</p>)}</div>;
  }
  const theme = document as ThemeDocument;
  return <div className="site-summary"><p>Accent {accents.find(item => item.value === theme.accent)?.label ?? theme.accent} · {fonts.find(item => item.value === theme.font)?.label ?? theme.font} · {theme.logoMediaId ? `logo média #${theme.logoMediaId}` : 'sans logo'}</p>
    {Object.entries(theme.footer).map(([code, text]) => <p key={code}><strong>{upper(code)}</strong> {text}</p>)}</div>;
}
