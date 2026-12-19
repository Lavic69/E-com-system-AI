// @ts-nocheck
// PROTOTYPE JETABLE (ticket « Jusqu'où la coque Vendure réelle peut-elle porter la direction Papier ? »).
// Trois niveaux d'intervention sur la coque, à comparer depuis la barre flottante ou par ?variant=1|2|3 :
//   1 = réglages prévus par Vendure seulement (couleurs, police, menu, langue) ;
//   2 = + feuille de style additionnelle (arrondis, ombres, titres en Urbanist) ;
//   3 = + règles CSS sur la structure interne de la coque (cadre, entrée active, libellé du bas).
// Lancer : node infra/tests/g2/dev.mjs --session=C   puis ouvrir http://127.0.0.1:5103/dashboard/?variant=3
// Captures : node apps/dashboard/prototype-coque-papier/capture.mjs <dossier> [--tailles] [--niveaux=1,2,3]
// Rien ici n'est destiné à main : pas de tests, données fictives sur les deux pages Papier.
import { defineDashboardExtension, useUserSettings } from '@vendure/dashboard';
import { BarChart3, LayoutGrid, LayoutTemplate, ListChecks, Package, ShoppingBag, SlidersHorizontal, TrendingUp, UserCog, Users, Wrench } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { PapierPage } from './pages';

// ── Menu décidé dans « Quelle navigation pour l'administration ? » ─────────────────────────────────
// [adresse de l'entrée existante, libellé cible] ; une entrée absente du menu courant est ignorée.
const MENU = [
  { id: 'commandes', title: 'Commandes', icon: ShoppingBag, items: [['/orders', 'Commandes'], ['/checkout-payments', 'Paiements']] },
  { id: 'catalogue', title: 'Catalogue', icon: Package, items: [['/products', 'Produits'], ['/product-variants', 'Variantes'], ['/collections', 'Collections'],
    ['/assets', 'Médias des produits'], ['/catalogue-import', 'Importer des produits'], ['/option-groups', 'Options'], ['/facets', 'Facettes']] },
  { id: 'clients', title: 'Clients', icon: Users, items: [['/customers', 'Clients'], ['/customer-groups', 'Groupes de clients']] },
  { id: 'site', title: 'Site', icon: LayoutTemplate, items: [['/content', 'Pages'], ['/site/article', 'Blog'], ['/site/navigation', 'Navigation'], ['/site/media', 'Médias du site'],
    ['/site/theme', 'Thème'], ['/publication', 'Publication'], ['/conversation', 'Modifier par conversation']] },
  { id: 'croissance', title: 'Croissance', icon: TrendingUp, items: [['/promotions', 'Promotions']] },
  { id: 'analyses', title: 'Analyses', icon: BarChart3, items: [['/measurement/sales', 'Ventes'], ['/measurement/funnel', 'Tunnel']] },
  { id: 'reglages', title: 'Réglages', icon: SlidersHorizontal, placement: 'bottom', items: [['/channels', 'Marchés'], ['/shipping-methods', 'Modes de livraison'], ['/payment-methods', 'Modes de paiement'],
    ['/tax-categories', 'Catégories de taxe'], ['/tax-rates', 'Taux de taxe'], ['/countries', 'Pays'], ['/zones', 'Zones'], ['/stock-locations', 'Emplacements de stock'], ['/global-settings', 'Réglages généraux']] },
  { id: 'membres', title: 'Membres', icon: UserCog, placement: 'bottom', items: [['/administrators', 'Membres'], ['/roles', 'Rôles']] },
  { id: 'technique', title: 'Technique', icon: Wrench, placement: 'bottom', items: [['/platform-foundation', 'Vérification du socle'], ['/job-queue', 'File des tâches'], ['/scheduled-tasks', 'Tâches planifiées'],
    ['/settings-store', 'Magasin de réglages'], ['/api-keys', 'Clés d’API'], ['/sellers', 'Vendeurs']] },
];

function menuCible(config) {
  const anciens = new Map();
  for (const section of config.sections) for (const item of section.items ?? []) anciens.set(item.url, item);
  const prendre = (url, title, order) => { const item = anciens.get(url); return item ? { ...item, title, order } : null; };
  const accueil = config.sections.find(section => section.id === 'insights');
  const actions = anciens.get('/operations');
  const sections = MENU.map((section, index) => ({
    id: section.id, title: section.title, icon: section.icon, placement: section.placement ?? 'top', order: 300 + index * 100,
    items: section.items.map(([url, title], i) => prendre(url, title, (i + 1) * 100)).filter(Boolean),
  }));
  return { ...config, sections: [
    ...(accueil ? [{ ...accueil, title: 'Vue d’ensemble', icon: LayoutGrid, order: 100 }] : []),
    ...(actions ? [{ ...actions, title: 'Actions', icon: ListChecks, placement: 'top', order: 200 }] : []),
    ...sections,
  ] };
}

// ── Barre du prototype (hors design) et langue ───────────────────────────────────────────────────
const NIVEAUX = { 1: 'Réglages prévus', 2: '+ feuille de style', 3: '+ structure interne' };
const lireNiveau = () => {
  const demande = new URLSearchParams(location.search).get('variant');
  const garde = sessionStorage.getItem('papier-niveau');
  return NIVEAUX[demande] ? demande : NIVEAUX[garde] ? garde : '3';
};

function Prototype({ children }) {
  const { settings, setDisplayLanguage, setDisplayLocale, setTheme } = useUserSettings();
  const [niveau, setNiveau] = useState(lireNiveau);
  // Essai « extension qui force le français » de la recherche sur la langue : interface en français, région Belgique, thème clair.
  useEffect(() => {
    if (settings.displayLanguage !== 'fr') setDisplayLanguage('fr');
    if (settings.displayLocale !== 'BE') setDisplayLocale('BE');
    if (settings.theme !== 'light') setTheme('light');
  }, [settings.displayLanguage, settings.displayLocale, settings.theme]);
  useEffect(() => {
    document.documentElement.dataset.papier = niveau;
    sessionStorage.setItem('papier-niveau', niveau);
    const url = new URL(location.href);
    if (url.searchParams.get('variant') !== niveau) { url.searchParams.set('variant', niveau); history.replaceState(history.state, '', url); }
  }, [niveau]);
  useEffect(() => {
    const touche = e => {
      if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      const pas = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      if (pas) setNiveau(n => String(((+n - 1 + pas + 3) % 3) + 1));
    };
    document.addEventListener('keydown', touche);
    return () => document.removeEventListener('keydown', touche);
  }, []);
  const tourner = pas => setNiveau(n => String(((+n - 1 + pas + 3) % 3) + 1));
  return <>
    {children}
    {import.meta.env.DEV && createPortal(
      <div className="papier-proto" role="toolbar" aria-label="Prototype">
        <button onClick={() => tourner(-1)} aria-label="Niveau précédent">←</button>
        <output>{niveau} · {NIVEAUX[niveau]}</output>
        <button onClick={() => tourner(1)} aria-label="Niveau suivant">→</button>
        <hr />
        <a href="/dashboard/prototype-papier/actions">Actions Papier</a>
        <a href="/dashboard/prototype-papier/ventes">Ventes Papier</a>
        <a href="/dashboard/orders">Commandes natives</a>
      </div>, document.body)}
  </>;
}

defineDashboardExtension({
  navSections: menuCible,
  customProviders: [{ id: 'prototype-papier', component: Prototype, location: 'app' }],
  routes: [
    { path: '/prototype-papier/actions', component: () => <PapierPage page="actions" />, loader: () => ({ breadcrumb: 'Actions (page Papier, données fictives)' }) },
    { path: '/prototype-papier/ventes', component: () => <PapierPage page="ventes" />, loader: () => ({ breadcrumb: 'Ventes (page Papier, données fictives)' }) },
  ],
});
