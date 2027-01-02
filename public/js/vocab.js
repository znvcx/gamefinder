// Vocabulaire des jeux, partagé par le serveur et le navigateur : genres, thèmes et machines.
// Les clés sont les identifiants (« slugs ») de RAWG ; `words` sert à l'analyse sans IA (sans accents).

export const GENRES = {
  action: { label: 'Action', words: ['action', 'baston'] },
  adventure: { label: 'Aventure', words: ['aventures?', 'adventure', 'point and click', 'point & click'] },
  'role-playing-games-rpg': { label: 'RPG', words: ['rpg', 'jrpg', 'jeux? de roles?', 'role playing'] },
  shooter: { label: 'Tir', words: ['fps', 'tps', 'tir', 'shooters?', 'shoot'] },
  strategy: { label: 'Stratégie', words: ['strategies?', 'strategiques?', 'strategy', 'rts', '4x', 'tactiques?', 'tactical'] },
  simulation: { label: 'Simulation', words: ['simulations?', 'simulateurs?', 'simulator', 'sim'] },
  puzzle: { label: 'Réflexion', words: ['puzzles?', 'reflexion', 'enigmes?', 'casse ?-?tetes?'] },
  platformer: { label: 'Plateforme', words: ['platformers?', 'jeux? de plate-?formes?', 'plate-?former'] },
  racing: { label: 'Course', words: ['courses?', 'racing', 'voitures?', 'kart'] },
  sports: { label: 'Sport', words: ['sports?', 'foot', 'football', 'basket', 'tennis', 'golf', 'skate'] },
  fighting: { label: 'Combat', words: ['jeux? de combats?', 'versus fighting', 'fighting', 'vs fighting'] },
  arcade: { label: 'Arcade', words: ['arcade', 'shmup', 'beat ?them ?all'] },
  indie: { label: 'Indépendant', words: ['indes?', 'indies?', 'independants?'] },
  casual: { label: 'Détente', words: ['casual', 'sans prise de tete'] },
  family: { label: 'Familial', words: ['familial', 'famille', 'family', 'enfants?', 'kids'] },
  'massively-multiplayer': { label: 'MMO', words: ['mmo', 'mmorpg', 'massivement'] },
  card: { label: 'Cartes', words: ['jeux? de cartes?', 'deck ?-?building', 'deckbuilder', 'card game'] },
  'board-games': { label: 'Plateau', words: ['jeux? de plateau', 'jeux? de societe', 'board game'] },
  educational: { label: 'Éducatif', words: ['educatifs?', 'educational', 'apprendre'] },
};

// `pick` : proposé dans « Quels univers te plaisent ? » ; `also` : tags voisins comptés comme le même thème.
export const THEMES = {
  'open-world': { label: 'Monde ouvert', group: 'Façon de jouer', pick: true, words: ['mondes? ouverts?', 'open ?-?world'] },
  exploration: { label: 'Exploration', group: 'Façon de jouer', pick: true, words: ['explorer', 'exploration'] },
  'story-rich': { label: 'Belle histoire', group: 'Façon de jouer', pick: true, also: ['story', 'narrative'], words: ['histoire', 'scenario', 'narratifs?', 'recit', 'story'] },
  'choices-matter': { label: 'Choix qui comptent', group: 'Façon de jouer', also: ['multiple-endings'], words: ['choix', 'choices', 'plusieurs fins'] },
  'souls-like': { label: 'Souls-like', group: 'Façon de jouer', pick: true, words: ['souls ?-?likes?', 'dark souls like'] },
  roguelike: { label: 'Roguelike', group: 'Façon de jouer', pick: true, also: ['roguelite', 'rogue-like', 'rogue-lite', 'action-roguelike'], words: ['rogue ?-?likes?', 'rogue ?-?lites?'] },
  metroidvania: { label: 'Metroidvania', group: 'Façon de jouer', pick: true, words: ['metroidvanias?'] },
  stealth: { label: 'Infiltration', group: 'Façon de jouer', pick: true, words: ['infiltration', 'discretion', 'stealth'] },
  survival: { label: 'Survie', group: 'Façon de jouer', pick: true, words: ['survie', 'survival'] },
  crafting: { label: 'Fabrication', group: 'Façon de jouer', words: ['craft', 'crafting', 'fabriquer'] },
  building: { label: 'Construction', group: 'Façon de jouer', pick: true, also: ['base-building', 'city-builder'], words: ['construire', 'construction', 'bati[rs]', 'city ?-?builder'] },
  management: { label: 'Gestion', group: 'Façon de jouer', pick: true, words: ['gestion', 'management', 'tycoon'] },
  sandbox: { label: 'Bac à sable', group: 'Façon de jouer', words: ['bac a sable', 'sandbox'] },
  'turn-based': { label: 'Tour par tour', group: 'Façon de jouer', pick: true, also: ['turn-based-strategy', 'turn-based-combat', 'turn-based-tactics'], words: ['tour par tour', 'turn ?-?based'] },
  'hack-and-slash': { label: 'Hack and slash', group: 'Façon de jouer', words: ['hack ?(?:and|n|&) ?slash', 'hack.?n.?slash'] },
  'tower-defense': { label: 'Tower defense', group: 'Façon de jouer', words: ['tower ?defen[sc]e'] },
  'visual-novel': { label: 'Visual novel', group: 'Façon de jouer', words: ['visual ?novels?', 'roman visuel'] },
  rhythm: { label: 'Rythme', group: 'Façon de jouer', also: ['music', 'rhythm-game'], words: ['rythme', 'rhythm', 'musical', 'musique'] },
  difficult: { label: 'Exigeant', group: 'Façon de jouer', pick: true, words: ['difficiles?', 'exigeants?', 'hardcore', 'challenge'] },
  vr: { label: 'Réalité virtuelle', group: 'Façon de jouer', words: ['vr', 'realite virtuelle'] },
  fantasy: { label: 'Fantasy', group: 'Univers', pick: true, also: ['dark-fantasy', 'magic'], words: ['fantasy', 'magie', 'dragons?', 'elfes?'] },
  'sci-fi': { label: 'Science-fiction', group: 'Univers', pick: true, also: ['futuristic'], words: ['science ?-?fiction', 'sci ?-?fi', 'sf', 'futuristes?'] },
  space: { label: 'Espace', group: 'Univers', pick: true, words: ['espace', 'spatiale?s?', 'space', 'galaxie'] },
  cyberpunk: { label: 'Cyberpunk', group: 'Univers', pick: true, words: ['cyberpunk'] },
  'post-apocalyptic': { label: 'Post-apocalyptique', group: 'Univers', pick: true, words: ['post ?-?apo(?:calyptiques?|calyptic)?', 'apocalypse'] },
  horror: { label: 'Horreur', group: 'Univers', pick: true, also: ['survival-horror', 'psychological-horror'], words: ['horreur', 'horror', 'flippants?', 'peur', 'effrayants?', 'angoissants?'] },
  zombies: { label: 'Zombies', group: 'Univers', words: ['zombies?', 'morts? ?-?vivants?'] },
  medieval: { label: 'Médiéval', group: 'Univers', pick: true, words: ['medieva(?:l|le|ux|les)', 'chevaliers?', 'moyen age'] },
  historical: { label: 'Historique', group: 'Univers', pick: true, words: ['historiques?', 'historical', 'epoque'] },
  war: { label: 'Guerre', group: 'Univers', also: ['military', 'world-war-ii'], words: ['guerre', 'militaires?', 'war'] },
  western: { label: 'Western', group: 'Univers', words: ['western', 'far ?west', 'cow-?boys?'] },
  pirates: { label: 'Pirates', group: 'Univers', words: ['pirates?'] },
  detective: { label: 'Enquête', group: 'Univers', pick: true, also: ['mystery', 'investigation', 'crime'], words: ['enquetes?', 'detectives?', 'policiers?', 'mysteres?'] },
  nature: { label: 'Nature', group: 'Univers', words: ['nature', 'ferme', 'agricole', 'jardin'] },
  anime: { label: 'Style anime', group: 'Ambiance', pick: true, words: ['anime', 'mangas?'] },
  atmospheric: { label: 'Atmosphère', group: 'Ambiance', pick: true, words: ['atmosphere', 'atmospheriques?', 'immersifs?', 'contemplatifs?'] },
  relaxing: { label: 'Relaxant', group: 'Ambiance', pick: true, also: ['cozy', 'relaxation', 'cute'], words: ['relaxants?', 'calmes?', 'cosy', 'cozy', 'zen', 'detendre', 'detente', 'reposants?', 'tranquilles?'] },
  funny: { label: 'Humour', group: 'Ambiance', pick: true, also: ['comedy', 'humor'], words: ['droles?', 'humour', 'marrants?', 'funny', 'rire'] },
  emotional: { label: 'Émouvant', group: 'Ambiance', pick: true, words: ['emouvants?', 'pleurer', 'emotions?', 'touchants?', 'poetiques?'] },
  'pixel-graphics': { label: 'Pixel art', group: 'Ambiance', pick: true, also: ['pixel-art', '8-bit', '16-bit'], words: ['pixel ?-?arts?', 'pixels?'] },
  retro: { label: 'Rétro', group: 'Ambiance', pick: true, also: ['classic', 'old-school'], words: ['retro', 'old ?school'] },
  'fast-paced': { label: 'Nerveux', group: 'Ambiance', pick: true, words: ['nerveux', 'rapides?', 'speed', 'frenetiques?'] },
  violent: { label: 'Violent', group: 'Ambiance', also: ['gore', 'blood'], words: ['violents?', 'violence', 'gore', 'sanglants?'] },
};

export const MODES = {
  solo: { label: 'Solo', tags: ['singleplayer'], words: ['solo', 'seule?', 'tout seul'] },
  coop: { label: 'Coopération', tags: ['co-op', 'cooperative', 'online-co-op', 'local-co-op', 'split-screen'], words: ['coop', 'co-op', 'cooperations?', 'cooperatifs?', 'a deux', 'a 2', 'en couple', 'ensemble'] },
  local: { label: 'Sur le même écran', tags: ['local-co-op', 'split-screen', 'local-multiplayer', 'shared-split-screen'], words: ['ecran partage', 'meme ecran', 'canape', 'en local', 'split ?-?screen'] },
  multi: { label: 'Multijoueur', tags: ['multiplayer', 'online-multiplayer', 'pvp', 'online-pvp', 'massively-multiplayer', 'co-op', 'online-co-op'], words: ['multi', 'multijoueurs?', 'multiplayer', 'en ligne', 'pvp', 'entre amis', 'competitifs?'] },
};

// Machines proposées dans les réglages ; `runs` : ce qu'elles font aussi tourner.
export const PLATFORMS = [
  { id: 4, name: 'PC', short: 'PC', words: ['pc', 'windows', 'steam', 'ordinateur', 'steam deck'] },
  { id: 187, name: 'PlayStation 5', short: 'PS5', runs: [18], words: ['ps5', 'playstation 5'] },
  { id: 18, name: 'PlayStation 4', short: 'PS4', words: ['ps4', 'playstation 4'] },
  { id: 186, name: 'Xbox Series S/X', short: 'Series', runs: [1], words: ['xbox series(?: [xs])?', 'series [xs]'] },
  { id: 1, name: 'Xbox One', short: 'One', words: ['xbox one'] },
  { id: 7, name: 'Nintendo Switch', short: 'Switch', words: ['switch', 'nintendo switch'] },
  { id: 5, name: 'macOS', short: 'Mac', words: ['mac', 'macos'] },
  { id: 6, name: 'Linux', short: 'Linux', words: ['linux'] },
  { id: 3, name: 'iOS', short: 'iOS', words: ['ios', 'iphone', 'ipad'] },
  { id: 21, name: 'Android', short: 'Android', words: ['android'] },
  { id: 16, name: 'PlayStation 3', short: 'PS3', words: ['ps3'] },
  { id: 15, name: 'PlayStation 2', short: 'PS2', words: ['ps2'] },
  { id: 19, name: 'PS Vita', short: 'Vita', words: ['vita'] },
  { id: 14, name: 'Xbox 360', short: '360', words: ['xbox 360'] },
  { id: 10, name: 'Wii U', short: 'Wii U', words: ['wii u'] },
  { id: 11, name: 'Wii', short: 'Wii', words: ['wii'] },
  { id: 8, name: 'Nintendo 3DS', short: '3DS', words: ['3ds'] },
];

/** Langues proposées pour les réponses de l'IA et les réglages de l'instance. */
export const LANGUAGES = [
  ['fr-FR', 'Français'],
  ['fr-CA', 'Français (Canada)'],
  ['en-US', 'Anglais'],
  ['es-ES', 'Espagnol'],
  ['de-DE', 'Allemand'],
  ['it-IT', 'Italien'],
  ['pt-BR', 'Portugais (Brésil)'],
];

/** Étiquettes techniques ou trop courantes : elles ne disent rien des goûts d'une personne. */
export const GENERIC_TAGS = new Set(
  `singleplayer multiplayer full-controller-support controller controller-support partial-controller-support steam-achievements steam-cloud
  steam-trading-cards steam-workshop steam-leaderboards steam-turn-notifications captions-available commentary-available includes-level-editor
  includes-source-sdk stats cross-platform-multiplayer in-app-purchases valve-anti-cheat-enabled true-achievements online 3d battle game console
  exclusive overlay moddable vr-supported family-sharing remote-play-together remote-play-on-tv remote-play-on-phone remote-play-on-tablet
  achievements early-access free-to-play online-multiplayer co-op cooperative online-co-op local-co-op split-screen local-multiplayer pvp online-pvp
  shared-split-screen massively-multiplayer third-person first-person 2d third-person-view side-scroller gameplay world new gun`.split(/\s+/)
);

// Tag voisin → thème principal (« roguelite » → « roguelike »).
const CANON = new Map();
for (const [key, t] of Object.entries(THEMES)) for (const a of t.also || []) if (!THEMES[a]) CANON.set(a, key);
export const canonTag = (slug) => CANON.get(slug) || slug;

const pretty = (slug) => {
  const s = String(slug).replace(/-/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const genreLabel = (k) => GENRES[k]?.label || pretty(k);
export const tagLabel = (k) => THEMES[canonTag(k)]?.label || pretty(k);
/** Libellé au milieu d'une phrase : minuscule, sauf les sigles (RPG, MMO). */
export const inText = (label) => (/^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1));
export const platformShort = (id) => PLATFORMS.find((p) => p.id === id)?.short || null;

/** Thèmes d'un jeu, sans les étiquettes techniques ni les doublons ; les thèmes connus d'abord. */
export function themesOf(tags = []) {
  const all = [...new Set(tags.map(canonTag))].filter((t) => !GENERIC_TAGS.has(t));
  return [...all.filter((t) => THEMES[t]), ...all.filter((t) => !THEMES[t])];
}
