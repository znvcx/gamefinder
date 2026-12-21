// État partagé de l'interface.
export const state = {
  about: null, // informations publiques de l'instance (images, inscriptions…)
  me: null, // compte connecté (null sinon)
  config: null, // configuration publique active
  configVersion: 0,
  previewConfig: null, // brouillon prévisualisé par l'administration
  pending: null, // recherche en cours de lancement { prompt, media, parent, mode }
  pitches: new Map(), // ref → argument de la dernière recherche (affiché sur la fiche)
  companions: new Set(), // personnes cochées dans « Avec qui ? »
  seen: new Map(), // id → ce qu'on sait déjà d'un jeu vu dans une liste (titre, image…), pour ouvrir sa fiche sans attendre
  marks: new Map(), // ref → marque connue côté client, pour garder les vues synchrones
  canGoBack: false, // la page en cours a été ouverte depuis l'application (le bouton « Retour » remonte l'historique)
};

export const go = (hash) => {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
};

/** Diffuse une marque modifiée à toutes les vues affichées. */
export function setMark(ref, mark) {
  state.marks.set(ref, mark);
  window.dispatchEvent(new CustomEvent('gf:mark', { detail: { ref, mark } }));
}
export const markFor = (item) => (state.marks.has(item.ref) ? state.marks.get(item.ref) : item.mark || null);

/** Remplace l'adresse sans recharger la vue (recherche « en cours » → recherche enregistrée). */
export const replaceHash = (hash) => window.dispatchEvent(new CustomEvent('gf:replace', { detail: hash }));
