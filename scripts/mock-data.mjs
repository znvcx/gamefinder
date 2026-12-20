// Catalogue d'exemple du faux RAWG : de vrais jeux, avec des chiffres approximatifs qui ne servent qu'aux essais.
// [titre, sortie, genres, thèmes, machines, presse, heures, notoriété, âge, studio]
const A = 'action';
const V = 'adventure';
const R = 'role-playing-games-rpg';
const I = 'indie';
const S = 'strategy';
const M = 'simulation';
const ALL = [4, 187, 18, 186, 1, 7];
const CONSOLES = [4, 187, 18, 186, 1];
const PCS = [4, 5, 6];

export const GAMES = [
  ['Hollow Knight', '2017-02-23', [A, V, I, 'platformer'], 'metroidvania souls-like difficult atmospheric exploration fantasy', [...PCS, 18, 1, 7], 88, 27, 9200, 'everyone-10-plus', 'Team Cherry'],
  ['Hollow Knight: Silksong', '2025-09-04', [A, V, I, 'platformer'], 'metroidvania souls-like difficult atmospheric exploration fantasy fast-paced', [...PCS, ...ALL], 90, 30, 5400, 'everyone-10-plus', 'Team Cherry'],
  ['Stardew Valley', '2016-02-26', [M, R, I], 'relaxing nature pixel-graphics building crafting cute co-op funny', [...PCS, 18, 1, 7, 3, 21], 89, 40, 8800, 'everyone-10-plus', 'ConcernedApe'],
  ['Celeste', '2018-01-25', [A, I, 'platformer'], 'difficult pixel-graphics emotional story-rich fast-paced', [...PCS, 18, 1, 7], 91, 8, 5100, 'everyone-10-plus', 'Maddy Makes Games'],
  ['Hades', '2020-09-17', [A, R, I], 'roguelike story-rich fast-paced hack-and-slash fantasy funny', [...ALL, 5], 93, 22, 7600, 'teen', 'Supergiant Games'],
  ['Hades II', '2025-09-25', [A, R, I], 'roguelike story-rich fast-paced hack-and-slash fantasy', [4, 5, 7], 94, 30, 3900, 'teen', 'Supergiant Games'],
  ['Bastion', '2011-07-20', [A, R, I], 'story-rich atmospheric post-apocalyptic fantasy', [...PCS, 18, 1, 7], 86, 7, 4400, 'everyone-10-plus', 'Supergiant Games'],
  ['The Witcher 3: Wild Hunt', '2015-05-18', [A, V, R], 'open-world story-rich fantasy choices-matter medieval violent', ALL, 92, 51, 21000, 'mature', 'CD PROJEKT RED'],
  ['Cyberpunk 2077', '2020-12-10', [A, V, R, 'shooter'], 'open-world cyberpunk story-rich sci-fi choices-matter violent', CONSOLES, 86, 26, 14500, 'mature', 'CD PROJEKT RED'],
  ['Disco Elysium', '2019-10-15', [V, R, I], 'story-rich detective choices-matter emotional funny atmospheric', [4, 5, 187, 18, 186, 1, 7], 91, 24, 6100, 'mature', 'ZA/UM'],
  ['Outer Wilds', '2019-05-28', [V, I, 'puzzle'], 'exploration space sci-fi open-world atmospheric detective emotional', ALL, 85, 16, 5200, 'everyone-10-plus', 'Mobius Digital'],
  ['Subnautica', '2018-01-23', [A, V, M, I], 'survival exploration open-world crafting sci-fi building atmospheric', [...CONSOLES, 7, 5], 87, 22, 8100, 'everyone-10-plus', 'Unknown Worlds'],
  ['Elden Ring', '2022-02-25', [A, R], 'souls-like open-world difficult fantasy exploration co-op dark-fantasy', CONSOLES, 95, 58, 11800, 'mature', 'FromSoftware'],
  ['Dark Souls III', '2016-04-11', [A, R], 'souls-like difficult fantasy atmospheric co-op dark-fantasy', [4, 18, 1], 89, 40, 12100, 'mature', 'FromSoftware'],
  ['Sekiro: Shadows Die Twice', '2019-03-22', [A, V], 'souls-like difficult stealth historical hack-and-slash', [4, 18, 1], 90, 33, 8900, 'mature', 'FromSoftware'],
  ['Slay the Spire', '2019-01-23', [S, I, 'card'], 'roguelike turn-based difficult fantasy', [...PCS, 18, 1, 7, 3, 21], 89, 20, 5900, 'everyone-10-plus', 'Mega Crit'],
  ['Balatro', '2024-02-20', [S, I, 'card', 'casual'], 'roguelike pixel-graphics relaxing funny', [...ALL, 5, 3, 21], 90, 25, 3800, 'everyone-10-plus', 'LocalThunk'],
  ['Into the Breach', '2018-02-27', [S, I], 'turn-based roguelike sci-fi pixel-graphics difficult', [...PCS, 7], 90, 12, 3300, 'everyone', 'Subset Games'],
  ['FTL: Faster Than Light', '2012-09-14', [S, M, I], 'roguelike space sci-fi difficult management pixel-graphics', PCS, 84, 18, 6700, null, 'Subset Games'],
  ['Portal 2', '2011-04-18', [A, 'shooter', 'puzzle'], 'co-op funny sci-fi story-rich', [...PCS, 7, 14, 16], 95, 11, 19500, 'everyone-10-plus', 'Valve'],
  ['Portal', '2007-10-09', [A, 'puzzle'], 'funny sci-fi story-rich', [...PCS, 7, 14, 16], 90, 4, 16800, 'teen', 'Valve'],
  ['It Takes Two', '2021-03-26', [A, V, 'platformer'], 'co-op local-co-op split-screen story-rich funny emotional', ALL, 89, 13, 5600, 'teen', 'Hazelight'],
  ['Overcooked! 2', '2018-08-06', [M, I, 'casual', 'family'], 'co-op local-co-op funny fast-paced', [...CONSOLES, 7], 81, 9, 4300, 'everyone', 'Ghost Town Games'],
  ['Unpacking', '2021-11-02', [M, I, 'puzzle', 'casual'], 'relaxing pixel-graphics story-rich emotional', [...PCS, ...ALL], 83, 4, 1900, 'teen', 'Witch Beam'],
  ['A Short Hike', '2019-07-30', [V, I, 'family'], 'exploration relaxing pixel-graphics nature funny open-world', [...PCS, 18, 1, 7], 88, 2, 2400, 'everyone', 'adamgryu'],
  ['Firewatch', '2016-02-09', [V, I], 'story-rich atmospheric detective emotional nature exploration', [...PCS, 18, 1, 7], 81, 5, 8300, 'mature', 'Campo Santo'],
  ['Journey', '2012-03-13', [V, I], 'atmospheric emotional exploration relaxing', [4, 18, 16, 3], 92, 2, 5200, 'everyone', 'thatgamecompany'],
  ['What Remains of Edith Finch', '2017-04-24', [V, I], 'story-rich emotional atmospheric detective', ALL, 89, 3, 5000, 'teen', 'Giant Sparrow'],
  ['Return of the Obra Dinn', '2018-10-18', [V, I, 'puzzle'], 'detective story-rich historical atmospheric pirates', [4, 5, 18, 1, 7], 89, 9, 3700, 'mature', 'Lucas Pope'],
  ['Chants of Sennaar', '2023-09-05', [V, I, 'puzzle'], 'atmospheric exploration stealth story-rich', [4, 18, 1, 7], 85, 8, 900, 'everyone', 'Rundisc'],
  ['Tunic', '2022-03-16', [A, V, I], 'souls-like exploration fantasy cute difficult', [...ALL, 5], 85, 13, 2600, 'everyone-10-plus', 'Isometricorp Games'],
  ['Dave the Diver', '2023-06-28', [A, V, M, I], 'management exploration pixel-graphics funny relaxing', [4, 5, 187, 18, 7], 90, 25, 2300, 'teen', 'MINTROCKET'],
  ['Factorio', '2020-08-14', [S, M, I], 'building management crafting sandbox survival sci-fi', [...PCS, 7], 90, 48, 4800, 'teen', 'Wube Software'],
  ['Cities: Skylines', '2015-03-10', [S, M], 'building management sandbox relaxing', [...PCS, 18, 1, 7], 85, 30, 8700, 'everyone', 'Colossal Order'],
  ['RimWorld', '2018-10-17', [S, M, I], 'management survival building sandbox sci-fi story-rich', PCS, 87, 45, 4100, 'mature', 'Ludeon Studios'],
  ["Baldur's Gate 3", '2023-08-03', [V, R, S], 'turn-based fantasy story-rich choices-matter co-op', [4, 5, 187, 186], 96, 70, 9100, 'mature', 'Larian Studios'],
  ['Divinity: Original Sin 2', '2017-09-14', [R, S], 'turn-based fantasy story-rich choices-matter co-op', [4, 5, 18, 1, 7], 93, 60, 6800, 'mature', 'Larian Studios'],
  ['Clair Obscur: Expedition 33', '2025-04-24', [R], 'turn-based fantasy story-rich emotional atmospheric', [4, 187, 186], 92, 30, 4600, 'mature', 'Sandfall Interactive'],
  ['Persona 5 Royal', '2019-10-31', [V, R], 'turn-based anime story-rich stealth', ALL, 95, 100, 5300, 'mature', 'Atlus'],
  ['Triangle Strategy', '2022-03-04', [R, S], 'turn-based fantasy medieval choices-matter pixel-graphics', [4, 7], 83, 35, 700, 'teen', 'Artdink'],
  ['Resident Evil 4', '2023-03-23', [A, V, 'shooter'], 'horror survival-horror zombies violent', [4, 5, 187, 18, 186], 93, 16, 5900, 'mature', 'Capcom'],
  ['Amnesia: The Bunker', '2023-06-06', [V, I], 'horror survival-horror difficult war atmospheric', [4, 18, 1], 77, 6, 800, 'mature', 'Frictional Games'],
  ['SOMA', '2015-09-21', [A, V, I], 'horror sci-fi story-rich atmospheric emotional', [...PCS, 18, 1], 84, 9, 6200, 'mature', 'Frictional Games'],
  ['Alien: Isolation', '2014-10-06', [A, V], 'horror stealth sci-fi survival-horror space', [...PCS, 18, 1, 7], 81, 18, 8600, 'mature', 'Creative Assembly'],
  ['Forza Horizon 5', '2021-11-04', ['racing', 'sports', M], 'open-world fast-paced multiplayer', [4, 186, 1, 187], 92, 20, 5800, 'everyone', 'Playground Games'],
  ['Rocket League', '2015-07-07', ['racing', 'sports', A, I], 'multiplayer fast-paced funny split-screen', CONSOLES.concat(7), 86, 30, 13000, 'everyone', 'Psyonix'],
  ['Mario Kart 8 Deluxe', '2017-04-27', ['racing', 'family', 'arcade'], 'multiplayer split-screen funny fast-paced', [7], 92, 15, 3500, 'everyone', 'Nintendo'],
  ['The Legend of Zelda: Breath of the Wild', '2017-03-03', [A, V], 'open-world exploration fantasy survival crafting', [7, 10], 97, 50, 6200, 'everyone-10-plus', 'Nintendo'],
  ['Super Mario Odyssey', '2017-10-27', ['platformer', 'family', V], 'exploration funny', [7], 97, 13, 3900, 'everyone-10-plus', 'Nintendo'],
  ['Cuphead', '2017-09-29', [A, I, 'platformer', 'arcade'], 'difficult retro co-op local-co-op fast-paced', [4, 5, 18, 1, 7], 88, 11, 7900, 'everyone-10-plus', 'Studio MDHR'],
  ['Cult of the Lamb', '2022-08-11', [A, S, I], 'roguelike management building cute dark-fantasy funny', [...ALL, 5], 82, 14, 2700, 'teen', 'Massive Monster'],
  ['Dredge', '2023-03-30', [V, R, I], 'horror exploration atmospheric nature detective', ALL, 82, 11, 1500, 'teen', 'Black Salt Games'],
  ['Citizen Sleeper', '2022-05-05', [V, R, I], 'story-rich cyberpunk sci-fi space choices-matter emotional', [4, 5, 187, 18, 186, 1, 7], 82, 7, 800, 'teen', 'Jump Over The Age'],
  ['Ori and the Will of the Wisps', '2020-03-11', [A, V, 'platformer'], 'metroidvania atmospheric emotional exploration nature', [4, 186, 1, 7], 90, 12, 5500, 'everyone', 'Moon Studios'],
  ['Death Must Die', '2023-11-14', [A, R, I], 'roguelike hack-and-slash pixel-graphics fantasy', [4], null, 15, 160, null, 'Realm Archive'],
  ['Loop Hero', '2021-03-04', [S, R, I], 'roguelike pixel-graphics retro fantasy', [...PCS, 7], 82, 20, 2100, 'teen', 'Four Quarters'],
  ['Norco', '2022-03-24', [V, I], 'story-rich pixel-graphics sci-fi detective atmospheric', [4, 5, 187, 18, 186, 1], 89, 6, 240, 'mature', 'Geography of Robots'],
  ['Paradise Killer', '2020-09-04', [V, I], 'detective open-world exploration atmospheric', ALL, 82, 12, 380, 'mature', 'Kaizen Game Works'],
  ['Tactical Breach Wizards', '2024-08-22', [S, I], 'turn-based funny fantasy story-rich', [4], 90, 14, 310, 'teen', 'Suspicious Developments'],
  ['Pentiment', '2022-11-15', [V, R], 'historical detective story-rich choices-matter medieval', ALL, 86, 16, 720, 'teen', 'Obsidian Entertainment'],
];

/** Sorties récentes et à venir : calées sur la date du jour pour que l'accueil en montre toujours. */
export const RECENT = [
  ['Lanterne & Marée', -20, [V, I], 'exploration relaxing nature atmospheric story-rich', [4, 7], 84, 9, 620, 'everyone', 'Studio Exemple'],
  ['Orbite Nord', -45, [S, M], 'space sci-fi management building', [4, 187, 186], 81, 22, 540, 'everyone-10-plus', 'Atelier Démo'],
  ['Cendres du Roi', -60, [A, R], 'souls-like dark-fantasy difficult medieval', CONSOLES, 79, 35, 880, 'mature', 'Atelier Démo'],
  ['Pixel Sous-bois', -80, [R, I], 'pixel-graphics cute turn-based nature', [4, 7], 86, 18, 430, 'everyone', 'Studio Exemple'],
  ['Les Dormeurs du Phare', 18, [V, I], 'horror detective atmospheric story-rich', [4, 187, 186], null, 0, 510, null, 'Studio Exemple'],
  ['Sillage', 40, [A, V, I], 'metroidvania exploration atmospheric space', [4, 187, 186, 7], null, 0, 760, null, 'Atelier Démo'],
  ['Royaume de Papier', 75, [S, R, I], 'turn-based medieval choices-matter funny', [4, 7], null, 0, 390, null, 'Studio Exemple'],
  ['Néon Minuit', 110, [A, 'racing'], 'cyberpunk fast-paced open-world', [4, 187, 186], null, 0, 640, null, 'Atelier Démo'],
  ['Le Dernier Verger', 130, [M, I], 'relaxing nature building cozy', [4, 7], null, 0, 420, null, 'Studio Exemple'],
];
