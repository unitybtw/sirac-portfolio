import { build, RIFLE, RIFLE_SIZE, RIFLE_PIVOT, RIFLE_MUZZLE, RIFLE_PORT } from './knightSprites';

// The weapon rack at the end of the page. Every weapon is 1-bit pixel art in
// the knight's style, drawn facing right: `pivot` is where the hand holds it,
// `muzzle` where shots leave (the tip, for the katana), `port` where shells
// fly out. Cells marked 'm' are the magazine/core: hidden while reloading.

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

// Singularity / Black Hole Cannon: containment rings around a floating void core ('m')
const BLACKHOLE = [
  '............................####..####..........',
  '.................##########..##....##..###......',
  '.......###################...#..mm..#...####....',
  '..########################....mmmmmm.....####...',
  '.##++++###################...mm....mm.....####..',
  '.##++++###################...mm....mm.....####..',
  '..########################....mmmmmm.....####...',
  '.......#########...#######...#..mm..#...####....',
  '..........######....######...##....##..###......',
  '..........#####......#####..####..####..........',
  '.........#####..................................',
];

// Hyper-Velocity Railgun: twin magnetic rails with glowing capacitor cells ('m')
const RAILGUN = [
  '...............######.......................................',
  '.........##################################################.',
  '....#######################################################.',
  '.###++++############..mmmm..mmmm..mmmm..mmmm................',
  '.###++++############........................................',
  '.###++++############..mmmm..mmmm..mmmm..mmmm................',
  '....#######################################################.',
  '.........###########..##########...########################.',
  '..........######.#.##.......................................',
  '..........#####...###.......................................',
  '.........#####..............................................',
];

// Arc Tesla Emitter: concentric induction rings and forked lightning prongs
const TESLA = [
  '.........................##...##...##.......###..',
  '........................###..###..###.....####...',
  '........##################....#....#.....###.....',
  '..#######################mmmmmmmmmmmm####........',
  '.##++++##################mmmmmmmmmmmm###.........',
  '..#######################mmmmmmmmmmmm####........',
  '........##################....#....#.....###.....',
  '...........######..#####.###..###..###.....####..',
  '..........#####....#####..##...##...##.......###.',
  '.........#####...................................',
];

// Quantum Ricochet Disc Launcher: sleek angled chassis with spinning energy disc ('m')
const DISC = [
  '.........................mmmmmmmm.........',
  '...........#############mmmmmmmmmm####....',
  '.....###################mmmm..mmmm######..',
  '..######################mmmmmmmmmm########',
  '.##++++#################..mmmmmm..######..',
  '..##################......................',
  '.......######...###.......................',
  '......######....##........................',
  '.....#####................................',
];

// Minigun: six spinning barrels, a belt box under the grip ('m')
const MINIGUN = [
  '.....#######....................................',
  '...##############################################',
  '..###############++++++++++++++++++++++++++++++#.',
  '.###++++#########################################',
  '.###++++#########++++++++++++++++++++++++++++++#.',
  '..###############################################',
  '...####...#####.................................',
  '..........##.##mmmmmmm..........................',
  '.........##..##mmmmmmm..........................',
  '........##.....mmmmmmm..........................',
  '...............mmmmmmm..........................',
];

// Crossbow: a stock, a rail with the bolt on it ('m'), bow limbs at the front
const CROSSBOW = [
  '................................####....',
  '..............................##..#.....',
  '.............................#....#.....',
  '####........................#.....#.....',
  '##++##########################mmmmmmmmm#',
  '##++###########################.....#...',
  '####.....##.##..............#.....#.....',
  '........##..##...............#....#.....',
  '.......##.....................##..#.....',
  '................................####....',
];

// Flamethrower: a long nozzle over a fuel tank ('m'), pilot flame at the tip
const FLAMER = [
  '.............................................#.',
  '...#######################################..###',
  '..#########################################.#.#',
  '.##++++####################################.###',
  '..#######################################...#.',
  '......##.##.####mmmmmmmmmmmmmmmmmmm...........',
  '.....##..##.....mmmmmmmmmmmmmmmmmmm...........',
  '....##..........mmmmmmmmmmmmmmmmmmm...........',
  '..................#...............#...........',
];

// Grenade launcher: a stubby barrel over a revolving drum ('m')
const LAUNCHER = [
  '........#################################',
  '..#######################################',
  '.##++++###############++++++++++++++++###',
  '..#######################################',
  '.......####..#mmmmmmmmmmm#..............',
  '......##.##..#mmmmmmmmmmm#..............',
  '.....##......#mmmmmmmmmmm#..............',
  '....##........###########...............',
];

const art = (rows) => ({ cells: build([[rows, 0, 0]]), size: [Math.max(...rows.map((r) => r.length)), rows.length] });

// kind: auto | semi | pellets | blade | pierce | rocket | blackhole | railgun | tesla | disc | bolt | flame | grenade
export const WEAPONS = [
  {
    id: 'ak', key: '1', kind: 'auto', cells: RIFLE, size: RIFLE_SIZE, pivot: RIFLE_PIVOT, muzzle: RIFLE_MUZZLE, port: RIFLE_PORT,
    mag: 30, reload: 1300, rate: 95, dmg: 1, head: 2, bloom: [0.004, 0.005, 0.035], kick: 1,
    name: { tr: 'AK', en: 'AK' },
    note: { tr: 'Otomatik, 30 mermi.', en: 'Automatic, 30 rounds.' },
  },
  {
    id: 'deagle', key: '2', kind: 'semi', ...art(DEAGLE), pivot: [4, 8], muzzle: [24, 1], port: [14, 0],
    mag: 7, reload: 1100, rate: 260, dmg: 5, head: 9, bloom: [0.002, 0.03, 0.08], kick: 1.8, breaks: true,
    name: { tr: 'Deagle', en: 'Deagle' },
    note: { tr: 'Ağır tek atış. Kalkanı kırar, saldırısını böler.', en: 'Heavy single shots. Breaks his guard and his swings.' },
  },
  {
    id: 'shotgun', key: '3', kind: 'pellets', ...art(SHOTGUN), pivot: [12, 6], muzzle: [48, 2], port: [20, 2],
    mag: 6, reload: 1700, rate: 850, dmg: 1, head: 1, pellets: 8, spread: 0.2, range: 460, bloom: [0, 0, 0], kick: 2.2,
    name: { tr: 'Pompalı', en: 'Shotgun' },
    note: { tr: 'Sekiz saçma. Yakında yıkıcı, şövalyeyi geri iter.', en: 'Eight pellets. Brutal up close, knocks him back.' },
  },
  {
    id: 'katana', key: '4', kind: 'blade', ...art(KATANA), pivot: [6, 3], muzzle: [50, 1],
    mag: 0, rate: 300, dmg: 5, head: 5, finisher: 11,
    name: { tr: 'Katana', en: 'Katana' },
    note: { tr: 'Üç vuruşluk kombo. Kılıcını tam zamanında karşıla, dalgalarını kes.', en: 'Three-cut combo. Parry his sword on time, cut his waves.' },
  },
  {
    id: 'uzi', key: '5', kind: 'auto', ...art(UZI), pivot: [13, 7], muzzle: [27, 2], port: [16, 0],
    mag: 32, reload: 1000, rate: 58, dmg: 1, head: 2, bloom: [0.015, 0.004, 0.055], kick: 0.6,
    name: { tr: 'Uzi', en: 'Uzi' },
    note: { tr: 'Çok hızlı, çok dağınık. Atılırken bile ateş et.', en: 'Very fast, very wild. Fire while dashing.' },
  },
  {
    id: 'sniper', key: '6', kind: 'pierce', ...art(SNIPER), pivot: [14, 8], muzzle: [59, 5], port: [22, 4],
    mag: 5, reload: 2100, rate: 1150, dmg: 14, head: 24, bloom: [0, 0, 0], kick: 2.6,
    name: { tr: 'Keskin nişancı', en: 'Sniper' },
    note: { tr: 'Lazer nişangâh. Kalkanı ve sayfayı delip geçer.', en: 'Laser sight. Punches through his shield and the page.' },
  },
  {
    id: 'rpg', key: '7', kind: 'rocket', ...art(RPG), pivot: [15, 8], muzzle: [50, 4],
    mag: 1, reload: 2100, rate: 600, dmg: 20, radius: 100, bloom: [0, 0, 0], kick: 2.4,
    name: { tr: 'Roketatar', en: 'Rocket launcher' },
    note: { tr: 'Patlama sayfayı söker. Ayağına sık, roketle zıpla.', en: 'The blast tears up the page. Fire at your feet to rocket-jump.' },
  },
  {
    id: 'blackhole', key: '8', kind: 'blackhole', ...art(BLACKHOLE), pivot: [12, 8], muzzle: [47, 5],
    mag: 2, reload: 2600, rate: 1400, dmg: 3, collapseDmg: 14, radius: 165, duration: 5000, bloom: [0, 0, 0], kick: 2.0, breaks: true,
    name: { tr: 'Kara delik topu', en: 'Black hole gun' },
    note: { tr: 'Ekranın ortasında gerçek bir kara delik açar: ışığı büker, sayfanın tamamını ve şövalyeyi yutar. Yuttuğunu geri vermez; dövüş uzayda sürer.', en: 'Opens a real black hole in the middle of the screen: it bends light and eats the whole page, the knight too. Nothing comes back; the fight goes on in space.' },
  },
  {
    id: 'railgun', key: '9', kind: 'railgun', ...art(RAILGUN), pivot: [12, 8], muzzle: [59, 4],
    mag: 4, reload: 2200, rate: 850, dmg: 10, head: 15, chargedDmg: 28, chargedHead: 40, chargeMs: 520, bloom: [0, 0, 0], kick: 3.1, breaks: true,
    name: { tr: 'Raylı tüfek', en: 'Railgun' },
    note: { tr: 'Basılı tut, şarj et ve bırak: ekranı yaran elektromanyetik hiper-ışın.', en: 'Hold to charge and release: a screen-splitting hyper-velocity rail beam.' },
  },
  {
    id: 'tesla', key: '0', kind: 'tesla', ...art(TESLA), pivot: [11, 8], muzzle: [48, 4],
    mag: 16, reload: 1500, rate: 170, dmg: 2, head: 3, range: 430, bloom: [0, 0, 0], kick: 0.9,
    name: { tr: 'Tesla bobini', en: 'Tesla coil' },
    note: { tr: 'Hedefe kilitlenen zincir yıldırım. Hançerleri yakar, şövalyeyi şoklar.', en: 'Auto-arcing chain lightning. Fries daggers and jolts the knight with EMP.' },
  },
  {
    id: 'disc', key: '-', kind: 'disc', ...art(DISC), pivot: [9, 6], muzzle: [41, 3],
    mag: 6, reload: 1400, rate: 360, dmg: 6, bounceBonus: 4, maxBounces: 4, bloom: [0, 0, 0], kick: 1.2,
    name: { tr: 'Kuantum disk', en: 'Quantum disc' },
    note: { tr: 'Duvarlardan ve satırlardan seker; her sekmede hasarı artar, kalkanın arkasına geçer.', en: 'Ricochets off walls and lines; gains damage every bounce and slices behind his shield.' },
  },
  {
    id: 'minigun', key: 'z', kind: 'auto', ...art(MINIGUN), pivot: [11, 7], muzzle: [48, 3], port: [14, 6],
    mag: 120, reload: 2600, rate: 62, spinUp: 1100, slowRate: 180, heavy: 0.6, dmg: 1, head: 2, bloom: [0.025, 0.002, 0.075], kick: 0.8,
    name: { tr: 'Minigun', en: 'Minigun' },
    note: { tr: '120 mermi. Basılı tuttukça namlular hızlanır; ateş ederken yavaş yürürsün.', en: '120 rounds. The barrels spin faster the longer you hold; you walk slowly while firing.' },
  },
  {
    id: 'crossbow', key: 'x', kind: 'bolt', ...art(CROSSBOW), pivot: [10, 6], muzzle: [39, 4],
    mag: 1, reload: 750, rate: 300, dmg: 9, head: 16, speed: 1500, bloom: [0, 0, 0], kick: 1.3,
    name: { tr: 'Arbalet', en: 'Crossbow' },
    note: { tr: 'Sessiz ve ağır bir ok. Düşerek uçar, sayfaya saplanır, kafaya isabet ederse yere çivi gibi çakar.', en: 'A quiet, heavy bolt. It drops as it flies, sticks in the page, and a head shot pins him.' },
  },
  {
    id: 'flamer', key: 'c', kind: 'flame', ...art(FLAMER), pivot: [10, 6], muzzle: [46, 2],
    mag: 90, reload: 1900, rate: 40, dmg: 0.6, head: 0.6, burn: 1600, range: 250, bloom: [0, 0, 0], kick: 0.2,
    name: { tr: 'Alev makinesi', en: 'Flamethrower' },
    note: { tr: 'Kısa menzil. Alev kalkanın etrafından dolanır ve şövalyeyi bir süre yakmaya devam eder.', en: 'Short range. Flames wrap around his shield and keep him burning for a while.' },
  },
  {
    id: 'launcher', key: 'v', kind: 'grenade', ...art(LAUNCHER), pivot: [10, 5], muzzle: [41, 1],
    mag: 4, reload: 2200, rate: 520, dmg: 12, radius: 85, fuse: 1100, speed: 820, bloom: [0, 0, 0], kick: 1.8,
    name: { tr: 'Bombaatar', en: 'Grenade launcher' },
    note: { tr: 'Kavisli atış. Bombalar satırlardan seker; şövalyeye değince ya da süresi dolunca patlar.', en: 'Lobbed shots. Grenades bounce off the lines and burst on the knight or when the fuse runs out.' },
  },
];

// every weapon needs a head-shot value: a missing one turned the knight's health into NaN
for (const w of WEAPONS) w.head ??= w.dmg;

export const WEAPON = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));
export const fullMags = () => Object.fromEntries(WEAPONS.map((w) => [w.id, w.mag]));
