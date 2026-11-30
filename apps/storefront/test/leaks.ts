import { type CacheDimensions, type KeyFunction, dimensionNames } from '../src/cache.ts';

// Shared by the storefront tests (stand-in API) and by infra/tests/s21/publication.mjs (real API and PostgreSQL).
// Both serve the same shape: markets `belgique` (fr, en, EUR) and `etats-unis` (en, USD), a page `/accueil` whose text
// carries `ctx:<market>:<language>:v<n>`, a product `/produits/carafe` and a footer `pied <market> <language>`.

const only = (...names: (keyof CacheDimensions)[]): KeyFunction => value => JSON.stringify(names.map(name => value[name]));
const without = (...names: (keyof CacheDimensions)[]) => only(...dimensionNames.filter(name => !names.includes(name)));

/** Key functions that forget one partition. The leak scenario below must catch each of them.
 * Forgetting the published version alone is not in the list: the invalidation at publication and rollback
 * already drops those renderings, whatever the key (covered by the cache unit test). */
export const mixedKeys: Record<string, KeyFunction> = {
  // Publication, artifact and catalogue revision are per market too: forgetting the market means forgetting them all.
  'marché ignoré': only('languageCode', 'pageId', 'pageVersion'),
  'langue ignorée': without('languageCode'),
  'révision du catalogue ignorée': without('catalogRevision'),
  'page ignorée': without('pageId', 'pageVersion'),
};


/**
 * Serves two markets, two languages and two published versions, each context twice, with a catalogue change and a
 * rollback in between. Returns every response that shows another context's content, price or version.
 */
export async function leaks(base: string, steps: { publish(): unknown; rollback(): unknown; reprice(): unknown },
  prices: { belgique: [string, string]; 'etats-unis': string } = { belgique: ['1290', '1490'], 'etats-unis': '1590' }) {
  const found: string[] = [];
  const contexts = [['belgique', 'fr', 'EUR'], ['belgique', 'en', 'EUR'], ['etats-unis', 'en', 'USD']] as const;
  const state = { version: { belgique: 1, 'etats-unis': 1 }, price: { belgique: prices.belgique[0], 'etats-unis': prices['etats-unis'] } };
  async function round(label: string) {
    for (const [market, language, currency] of contexts) for (const path of ['', '/accueil', '/produits/carafe']) for (const pass of [1, 2]) {
      const response = await fetch(`${base}/${market}/${language}${path}`);
      const html = await response.text();
      const where = `${label} ${market}/${language}${path} #${pass}`;
      if (response.status !== 200) { found.push(`${where} : HTTP ${response.status}`); continue; }
      const marker = `ctx:${market}:${language}:v${state.version[market]}`;
      if (path !== '/produits/carafe' && !html.includes(marker)) found.push(`${where} : ${marker} absent`);
      for (const other of html.match(/ctx:[a-z-]+:[a-z]+:v\d/g) ?? []) if (other !== marker) found.push(`${where} : contenu ${other}`);
      for (const [, price, shown] of html.matchAll(/data-price="(\d+)" data-currency="([A-Z]+)"/g)) {
        if (shown !== currency || price !== state.price[market]) found.push(`${where} : prix ${price} ${shown}`);
      }
      if (!html.includes(`data-market="${market}"`) || !html.includes(`pied ${market} ${language}`)) found.push(`${where} : cadre d’un autre contexte`);
      const kind = path === '' ? 'index' : path === '/accueil' ? 'page' : 'product';
      if (!html.includes(`data-kind="${kind}"`)) found.push(`${where} : autre page servie`);
    }
  }
  await round('v1');
  await steps.publish(); state.version.belgique = 2; await round('v2');
  await steps.reprice(); state.price.belgique = prices.belgique[1]; await round('prix');
  await steps.rollback(); state.version.belgique = 1; await round('retour');
  return found;
}

