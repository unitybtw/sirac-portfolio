import { build, RIFLE, RIFLE_SIZE, RIFLE_PIVOT, RIFLE_MUZZLE, RIFLE_PORT } from './knightSprites';

// The weapon rack at the end of the page. Every weapon is 1-bit pixel art in
// the knight's style, drawn facing right: `pivot` is where the hand holds it,
// `muzzle` where shots leave (the tip, for the katana), `port` where shells
// fly out. Cells marked 'm' are the magazine (or the rocket): hidden while
// reloading.

const DEAGLE = [
  '...#####################',
  '..##-#-#################',
  '..######################',
  '..#######++++++++++####.',
  '..#####.##..............',
  '..#####..#.#............',
  '..#####...##............',
  '..#####.................',
  '.#####..................',
  '.#####..................',
  '.mmmmm..................',
  'mmmmm...................',
];

const SHOTGUN = [
  '..............................................#.',
  '...........#####################################',
  '#######..#######################################',
  '#++++++#########.......############.............',
  '#+++++++#######.#......#############++++++++++#.',
  '#++++++++####...#.#....############.............',
  '#++++++###......###.....................',
  '#+++++##........##......',
  '#++###..................',
  '###.....................',
];

const KATANA = [
  '.............##...................................',
  '.............##............................#######',
  '#+#+#+#+#+#+###################################...',
  '+#+#+#+#+#+#+##++++++++++++++++++++++++++++#......',
  '#+#+#+#+#+#+###...................................',
  '.............##...................................',
  '.............##...................................',
];

const UZI = [
  '.....#################.....',
  '....######################.',
  '....######################.',
  '....#####++++########......',
  '##..#####.....#.##.........',
  '.##.####......###..........',
  '..#####....#####...........',
  '...........#####...........',
  '...........#####...........',
  '...........mmmmm...........',
  '...........mmmmm...........',
  '...........mmmmm...........',
  '...........mmmmm...........',
];

const SNIPER = [
  '..............###.##########.###...........................',
  '..............######################.......................',
  '..............###.##########.###...........................',
  '..................##.......##..............................',
  '#######......##############################################',
  '#++++++#############################################....####',
  '#+++++++###########.......##..............................',
  '#++++++++#####.#.##.......mmmm............................',
  '#+++++++##.....###........mmmm............................',
  '#++++####.......##........................................',
  '#++###....................................................',
  '###.......................................................',
];

const RPG = [
  '.........................................mm.......',
  '.......................................mmmmmm.....',
  '...............................##....mmmmmmmmmm...',
  '###..###############################mmmmmmmmmmmm..',
  '#++##+++++++++++++++++++++++++++++##mmmmmmmmmmmmmm',
  '#++##+++++++++++++++++++++++++++++##mmmmmmmmmmmm..',
  '###..###############################mmmmmmmmmm...',
  '.............###.....###.............mmmmmm.....',
  '.............###.....###...............mm.......',
  '.............###..........',
  '............###...........',
];

const art = (rows) => ({ cells: build([[rows, 0, 0]]), size: [Math.max(...rows.map((r) => r.length)), rows.length] });

// kind: auto | semi | pellets | blade | pierce | rocket
export const WEAPONS = [
  {
    id: 'ak', kind: 'auto', cells: RIFLE, size: RIFLE_SIZE, pivot: RIFLE_PIVOT, muzzle: RIFLE_MUZZLE, port: RIFLE_PORT,
    mag: 30, reload: 1300, rate: 95, dmg: 1, head: 2, bloom: [0.004, 0.005, 0.035], kick: 1,
    name: { tr: 'AK', en: 'AK' },
    note: { tr: 'Otomatik, 30 mermi.', en: 'Automatic, 30 rounds.' },
  },
  {
    id: 'deagle', kind: 'semi', ...art(DEAGLE), pivot: [4, 8], muzzle: [24, 1], port: [14, 0],
    mag: 7, reload: 1100, rate: 260, dmg: 5, head: 9, bloom: [0.002, 0.03, 0.08], kick: 1.8, breaks: true,
    name: { tr: 'Deagle', en: 'Deagle' },
    note: { tr: 'Ağır tek atış. Kalkanı kırar, saldırısını böler.', en: 'Heavy single shots. Breaks his guard and his swings.' },
  },
  {
    id: 'shotgun', kind: 'pellets', ...art(SHOTGUN), pivot: [12, 6], muzzle: [48, 2], port: [20, 2],
    mag: 6, reload: 1700, rate: 850, dmg: 1, head: 1, pellets: 8, spread: 0.2, range: 460, bloom: [0, 0, 0], kick: 2.2,
    name: { tr: 'Pompalı', en: 'Shotgun' },
    note: { tr: 'Sekiz saçma. Yakında yıkıcı, şövalyeyi geri iter.', en: 'Eight pellets. Brutal up close, knocks him back.' },
  },
  {
    id: 'katana', kind: 'blade', ...art(KATANA), pivot: [6, 3], muzzle: [50, 1],
    mag: 0, rate: 300, dmg: 4, head: 4, finisher: 8,
    name: { tr: 'Katana', en: 'Katana' },
    note: { tr: 'Üç vuruşluk kombo. Kılıcını tam zamanında karşıla, dalgalarını kes.', en: 'Three-cut combo. Parry his sword on time, cut his waves.' },
  },
  {
    id: 'uzi', kind: 'auto', ...art(UZI), pivot: [13, 7], muzzle: [27, 2], port: [16, 0],
    mag: 32, reload: 1000, rate: 58, dmg: 1, head: 2, bloom: [0.015, 0.004, 0.055], kick: 0.6,
    name: { tr: 'Uzi', en: 'Uzi' },
    note: { tr: 'Çok hızlı, çok dağınık. Atılırken bile ateş et.', en: 'Very fast, very wild. Fire while dashing.' },
  },
  {
    id: 'sniper', kind: 'pierce', ...art(SNIPER), pivot: [14, 8], muzzle: [59, 5], port: [22, 4],
    mag: 5, reload: 2100, rate: 1150, dmg: 12, head: 22, bloom: [0, 0, 0], kick: 2.6,
    name: { tr: 'Keskin nişancı', en: 'Sniper' },
    note: { tr: 'Lazer nişangâh. Kalkanı ve sayfayı delip geçer.', en: 'Laser sight. Punches through his shield and the page.' },
  },
  {
    id: 'rpg', kind: 'rocket', ...art(RPG), pivot: [15, 8], muzzle: [50, 4],
    mag: 1, reload: 2300, rate: 600, dmg: 18, radius: 95, bloom: [0, 0, 0], kick: 2.4,
    name: { tr: 'Roketatar', en: 'Rocket launcher' },
    note: { tr: 'Patlama sayfayı söker. Ayağına sık, roketle zıpla.', en: 'The blast tears up the page. Fire at your feet to rocket-jump.' },
  },
];

export const WEAPON = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));
export const fullMags = () => Object.fromEntries(WEAPONS.map((w) => [w.id, w.mag]));
