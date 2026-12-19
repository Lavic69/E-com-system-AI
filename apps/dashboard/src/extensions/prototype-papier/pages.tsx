// @ts-nocheck
// PROTOTYPE JETABLE. Les pages « Ventes » et « Actions » de la direction Papier, reprises telles que validées
// sur le prototype HTML, données fictives comprises, pour les voir dans le volet de contenu de la vraie coque.
import { useEffect, useRef } from 'react';
import './pages.css';
import { ACTIONS, VENTES } from './pages-html';

const eur = n => n.toLocaleString('fr-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const JOURS = [['Sam', '5 déc.', 512.4, 0, 5, 5], ['Dim', '6 déc.', 688, 0, 6, 6], ['Lun', '7 déc.', 431.2, 0, 4, 4], ['Mar', '8 déc.', 742.8, 0, 6, 6],
  ['Mer', '9 déc.', 598, 48, 5, 4], ['Jeu', '10 déc.', 803.6, 126, 7, 5], ['Ven', '11 déc.', 510.4, 338, 5, 3]];
const D = [
  { id: 1, obj: 'Page « Accueil »', quoi: 'Remplacer le texte de présentation', m: 'BE · fr', rail: ['fait', 'ici', '', ''], etat: 'À valider', ton: '', quand: '11 déc. 09:12', res: 0.12, connu: null,
    avant: 'Bougies coulées à la main à Liège.', apres: 'Bougies coulées à la main à Liège, expédiées sous 48 h en Belgique.', version: 'Version 12 de la page', note: 'Cette proposition attend une approbation.' },
  { id: 2, obj: 'Page « À propos »', quoi: 'Ajouter une section sur l’atelier', m: 'BE · fr', rail: ['fait', 'ici', '', ''], etat: 'À valider', ton: '', quand: '11 déc. 08:40', res: 0.2, connu: null,
    avant: 'Aucune section à cet endroit.', apres: 'Nouvelle section « L’atelier » avec trois paragraphes et une image du catalogue.', version: 'Version 4 de la page', note: 'Cette proposition attend une approbation.' },
  { id: 3, obj: 'Email de confirmation', quoi: 'Envoyer pour la commande 1042', m: 'BE · fr', rail: ['fait', 'fait', 'ici', ''], etat: 'En attente du fournisseur', ton: 'att', quand: '11 déc. 14:02', res: 0.01, connu: null,
    avant: '', apres: '', version: 'Commande 1042', note: 'Le fournisseur n’a pas confirmé le résultat. La réservation est conservée pendant le rapprochement.' },
  { id: 4, obj: 'Page « Livraison et retours »', quoi: 'Mettre à jour les délais', m: 'US · en', rail: ['fait', 'fait', 'doute', ''], etat: 'À rapprocher', ton: 'att', quand: '10 déc. 17:26', res: 0.09, connu: null,
    avant: 'Ships in 5 to 7 days.', apres: 'Ships in 3 to 5 days.', version: 'Version 7 de la page', note: 'Cette connexion ne permet pas de retrouver le message. Vérifiez son résultat avant toute nouvelle action.' },
  { id: 5, obj: 'Page « Accueil »', quoi: 'Traduire en anglais', m: 'US · en', rail: ['fait', 'fait', 'fait', 'fait'], etat: 'Réussie', ton: 'ok', quand: '10 déc. 11:48', res: 0.1, connu: 0.08,
    avant: 'Bougies coulées à la main à Liège.', apres: 'Candles hand-poured in Liège.', version: 'Version 11 de la page', preuve: 'Version 11 enregistrée le 10 déc. à 11:49, relue par Camille Renard.' },
  { id: 6, obj: 'Page « Collection hiver »', quoi: 'Réécrire le titre', m: 'BE · fr', rail: ['fait', 'fait', 'echec', ''], etat: 'Échec confirmé', ton: 'ko', quand: '9 déc. 16:15', res: 0.05, connu: 0,
    avant: 'Collection hiver', apres: 'Les bougies de l’hiver', version: 'Version 3 de la page', note: 'La cible a changé depuis la proposition. Préparez une nouvelle proposition sur sa version actuelle.' },
];
const FILTRES = [['Toutes', () => true], ['À valider', d => d.etat === 'À valider'], ['À suivre', d => d.ton === 'att' || d.ton === 'ko'], ['Réussies', d => d.ton === 'ok']];
const rail = (r, long) => `<span class="rail ${long ? 'long' : ''}" style="--f:${Math.min(3, r.filter(c => c === 'fait').length)}" title="Proposition, décision, exécution, preuve">${r.map(c => `<i class="${c}"></i>`).join('')}</span>`;

function monterVentes(root) {
  root.querySelector('#graph').innerHTML = JOURS.map(([j, , s, p], i) => `<li class="${i === 6 ? 'auj' : ''}" title="${eur(s)} encaissé${p ? ', ' + eur(p) + ' en attente' : ''}" style="--s:${s / 10};--p:${p / 10}"><span class="s"></span>${p ? '<span class="p hachure"></span>' : ''}<b>${j}</b></li>`).join('');
  root.querySelector('#jours').innerHTML = [...JOURS].reverse().map(([j, d, s, p, c, r]) => `<li><b>${j} ${d}</b><b class="num">${eur(s)}</b><small>${c} commandes, ${r} réglées</small><small class="num ${p ? 'att' : ''}">${p ? eur(p) + ' en attente' : 'Tout est encaissé'}</small></li>`).join('');
}

function monterActions(root) {
  const filtres = root.querySelector('#filtres'), dossiers = root.querySelector('#dossiers'), fiche = root.querySelector('#fiche');
  let filtre = 0, choisi = 1;
  function dessiner() {
    filtres.innerHTML = FILTRES.map(([n, f], i) => `<button class="puce" aria-pressed="${i === filtre}" data-f="${i}">${n} <em>${D.filter(f).length}</em></button>`).join('');
    const vus = D.filter(FILTRES[filtre][1]);
    if (!vus.some(d => d.id === choisi)) choisi = vus[0]?.id;
    dossiers.innerHTML = vus.map(d => `<li class="dossier" data-id="${d.id}" aria-selected="${d.id === choisi}" tabindex="0">
      <div class="obj"><b>${d.obj}</b><span class="quoi">${d.quoi}</span></div>${rail(d.rail)}
      <div class="cout num">${eur(d.connu ?? d.res)}<small>${d.connu === null ? 'réservé' : 'coût connu'}</small></div>
      <div class="fin"><span class="etat ${d.ton}">${d.etat}</span><time>${d.quand} · ${d.m}</time></div></li>`).join('');
    const d = D.find(x => x.id === choisi);
    fiche.innerHTML = !d ? '<p>Aucun dossier dans ce filtre.</p>' : `
      <span class="etat ${d.ton}" style="align-self:flex-start">${d.etat}</span>
      <h2>${d.quoi}</h2><p>${d.obj} · ${d.m} · ${d.version}</p>
      ${rail(d.rail, true)}<div class="rail-noms"><span>Proposition</span><span>Décision</span><span>Exécution</span><span>Preuve</span></div>
      ${d.note ? `<div class="message ${d.ton === 'ko' ? 'ko' : ''}">${d.note}</div>` : ''}
      ${d.apres ? `<h3>Objet et proposition</h3><div class="avant-apres"><div><small>Actuel</small>${d.avant}</div><div><small>Proposé</small>${d.apres}</div></div>` : ''}
      <h3>Décision et coût</h3>
      <div class="jauge"><span class="plein-ardoise" style="width:${d.connu ? d.connu / d.res * 100 : 0}%"></span><span class="hachure" style="width:${d.connu === null ? 100 : 0}%"></span></div>
      <div class="paire" style="border:0;padding:4px 0"><span>Montant réservé</span><b class="num">${eur(d.res)}</b></div>
      <div class="paire" style="border:0;padding:4px 0"><span>Coût connu</span><b class="num">${d.connu === null ? 'Pas encore' : eur(d.connu)}</b></div>
      <h3>Résultat et preuves</h3><p>${d.preuve ?? 'Aucune preuve de réussite enregistrée.'}</p>
      ${d.etat === 'À valider' ? '<div class="boutons"><button class="btn plein">Approuver</button><button class="btn clair">Refuser</button></div>' : ''}
      ${d.ton === 'att' ? '<div class="boutons"><button class="btn plein">Vérifier le résultat</button></div>' : ''}
      <button class="lien">Ouvrir la page et son historique</button>`;
  }
  filtres.onclick = e => { const b = e.target.closest('[data-f]'); if (b) { filtre = +b.dataset.f; dessiner(); } };
  dossiers.onclick = e => { const li = e.target.closest('.dossier'); if (li) { choisi = +li.dataset.id; dessiner(); } };
  dessiner();
}

export function PapierPage({ page }: { page: 'ventes' | 'actions' }) {
  const ref = useRef(null);
  useEffect(() => { (page === 'ventes' ? monterVentes : monterActions)(ref.current); }, [page]);
  return <div className="pp-wrap"><div className="pp" ref={ref} dangerouslySetInnerHTML={{ __html: page === 'ventes' ? VENTES : ACTIONS }} /></div>;
}
