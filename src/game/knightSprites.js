// 1-bit pixel art for the knight and the rifle.
//
// Parts are drawn as text: '#' ink, '+' half-tone (a checkerboard, used for the
// cape, wood and shading), '-' erases what an earlier part drew, '.' leaves it.
// Frames overlay parts in order. Everything is drawn white on a `difference`
// canvas, so it reads black on light backgrounds and white on dark ones.

export const W = 32;
export const H = 32;
export const AX = 15; // column under the knight's centre: the pivot when he turns around

function parse(rows) {
  const cells = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const k = { '#': 1, '+': 2, '-': 0, m: 3 }[row[x]];
      if (k !== undefined) cells.push([x, y, k]);
    }
  });
  return cells;
}

// layers: [rows, x, y]. Returns [x, y, kind] cells; half-tone is resolved here.
// A layer with `ko` set first clears a one-cell ring around its own shape,
// so it reads as a separate piece where it overlaps what is behind it.
export function build(layers) {
  const grid = new Map();
  for (const [rows, ox, oy, ko] of layers) {
    const cells = parse(rows);
    if (ko) {
      const own = new Set(cells.filter((c) => c[2]).map(([x, y]) => `${x + ox},${y + oy}`));
      for (const [x, y, k] of cells) {
        if (!k) continue;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const key = `${x + ox + dx},${y + oy + dy}`;
            if (!own.has(key)) grid.delete(key);
          }
        }
      }
    }
    for (const [x, y, k] of cells) {
      const key = `${x + ox},${y + oy}`;
      if (k === 0) grid.delete(key);
      else grid.set(key, k);
    }
  }
  const out = [];
  grid.forEach((k, key) => {
    const [x, y] = key.split(',').map(Number);
    if (k === 2 && (x + y) % 2) return;
    out.push([x, y, k]);
  });
  return out;
}

// ── knight parts (facing right) ───────────────────────────────────
const HEAD = [
  '......####....',
  '...+++#####...',
  '.+++++..##....',
  '++++..######..',
  '+....########.',
  '.....########.',
  '.....##------.',
  '.....########.',
  '.....###-#-##.',
  '.....########.',
  '......######..',
];

const TORSO = [
  '...######..',
  '###-####-##',
  '###-####-##',
  '.#-######-#',
  '...######..',
  '...######..',
  '...###++#..',
  '...##++++..',
  '..########.',
  '..#-####-#.',
];

const CAPE = {
  hang: [
    '.......+++',
    '......#+++',
    '.....#++++',
    '.....#++++',
    '....#+++++',
    '....#+++++',
    '...#++++++',
    '...#++++++',
    '..#+++++++',
    '..#+++++++',
    '.#++++++++',
    '.#+++++++.',
    '#++++++++.',
    '#+++#+++..',
    '#.#..#.#..',
  ],
  wind: [
    '........++++',
    '.....#++++++',
    '...##+++++++',
    '.##++++++++.',
    '#+++++++++..',
    '.#++++++....',
    '..#+++++....',
    '...#+.#+....',
  ],
  up: [
    '#.#.....',
    '#+#+....',
    '#++++...',
    '.#+++++.',
    '..#+++++',
    '...#++++',
    '....+++.',
  ],
};

const SHIELD_BACK = [
  '######',
  '######',
  '##-###',
  '#---##',
  '##-###',
  '##-###',
  '######',
  '.####.',
  '.####.',
  '..##..',
];

const SHIELD_FRONT = [
  '########',
  '#------#',
  '#-####-#',
  '#-#--#-#',
  '#-####-#',
  '#--##--#',
  '#--##--#',
  '#-####-#',
  '.#-##-#.',
  '.#----#.',
  '..#--#..',
  '...##...',
];

const LEGS = {
  stand: [
    '.########.',
    '.##-##-##.',
    '..###.###.',
    '..###.###.',
    '.####.####',
    '..###.###.',
    '..###.###.',
    '..###.###.',
    '..####.####',
    '.#####.#####',
  ],
  stance: [
    '..########..',
    '..##-##-##..',
    '..###..###..',
    '.###....###.',
    '####....####',
    '###......###',
    '###......###',
    '###......###',
    '####.....####',
    '#####....#####',
  ],
  lunge: [
    '...########....',
    '...##-##-##....',
    '..###...####...',
    '.###......###..',
    '####.......###.',
    '###.........###',
    '##..........###',
    '##...........###',
    '##...........####',
    '##...........#####',
  ],
  run: [
    [
      '..########..',
      '..##-##-##..',
      '.###...####.',
      '###.....###.',
      '###......###',
      '##.......###',
      '.##.......###',
      '..##......####',
      '...#.....#####',
      '...........',
    ],
    [
      '..########.',
      '..##-##-##.',
      '...######..',
      '...###.##..',
      '...###.###.',
      '..###...##.',
      '..###...##.',
      '..##....###',
      '.###....####',
      '.####......',
    ],
    [
      '..########..',
      '..##-##-##..',
      '..####..###.',
      '..###....###',
      '.###......###',
      '.###......##.',
      '###......##..',
      '####.....#...',
      '#####........',
      '.............',
    ],
    [
      '..########.',
      '..##-##-##.',
      '...######..',
      '...##.###..',
      '..###.###..',
      '..##...###.',
      '..##...###.',
      '.###....##.',
      '.####..###.',
      '......####.',
    ],
  ],
  jump: [
    '.########.',
    '.##-##-##.',
    '..###.###.',
    '.####..###',
    '####...###',
    '###...###.',
    '.##..####.',
    '....####..',
  ],
  fall: [
    '.########..',
    '.##-##-##..',
    '..###..###.',
    '.###....###',
    '###......##',
    '###......##',
    '##.......###',
    '##.......####',
  ],
  kneel: [
    '.########.....',
    '.##-##-##.....',
    '..###.#######.',
    '..###.########',
    '.####.....###.',
    '.###......###.',
    '.#########.###',
    '###########.##',
  ],
};

// Sword arms. The blade is solid with a half-tone edge.
const ARM = {
  // sword held upright in front
  up: [
    '....#.....',
    '....##....',
    '....#+....',
    '....#+....',
    '....#+....',
    '....#+....',
    '....#+....',
    '....#+....',
    '....#+....',
    '....#+....',
    '....#+....',
    '....#+....',
    '##..#+....',
    '##..#+....',
    '.#.######.',
    '.#######..',
    '..####....',
    '....##....',
  ],
  // running: sword trailing low and back
  low: [
    '##........',
    '##........',
    '.##.......',
    '..###.....',
    '..####....',
    '.#.##.....',
    '#...#.....',
    '#....#....',
    '.+....#...',
    '.......#..',
  ],
  // raised behind the head before a cut
  raised: [
    '+.............',
    '#+............',
    '.#+...........',
    '..#+..........',
    '...#+.........',
    '....#+........',
    '.....#+.#.....',
    '......####....',
    '.......####...',
    '......#.###...',
    '.........##...',
    '.........##...',
  ],
  // the cut: blade forward and level
  slash: [
    '##.................',
    '##.................',
    '.##...#............',
    '..#####............',
    '...################',
    '..#####++++++++++++',
    '......#............',
  ],
  // thrust while lunging, lower
  thrust: [
    '##..................',
    '##..................',
    '.##.................',
    '..##..#.............',
    '...#######..........',
    '....##################',
    '...#######+++++++++++',
    '......#..............',
  ],
  // pulled back while the shield is up
  back: [
    '#.........',
    '.#........',
    '..#.......',
    '...#......',
    '....#.....',
    '.....##...',
    '.....###..',
    '....#.##..',
    '.......#..',
  ],
  // raised straight up to celebrate
  high: [
    '...#....',
    '...##...',
    '...#+...',
    '...#+...',
    '...#+...',
    '...#+...',
    '...#+...',
    '...#+...',
    '...#+...',
    '.######.',
    '..####..',
    '..####..',
    '..##.##.',
    '.##..##.',
    '##...##.',
  ],
  // kneeling, both hands on the pommel of a planted sword
  planted: [
    '...####...',
    '..######..',
    '...####...',
    '.########.',
    '....#+....',
    '....#+....',
    '....#+....',
    '....#+....',
    '....#+....',
    '....#+....',
    '....#+....',
    '.....#....',
  ],
  // thrown back when hit hard
  flail: [
    '.......#.',
    '......#..',
    '.....#...',
    '....#....',
    '##.#.....',
    '####.....',
    '.##......',
  ],
};

// The cut leaves an arc in the air in front of him.
const ARC = [
  '++##..........',
  '....###.......',
  '.......##.....',
  '........##....',
  '.........##...',
  '..........#...',
  '..........##..',
  '...........#..',
  '...........#..',
  '...........+..',
  '..........+...',
];

const up = (dy, layers) => layers.map(([rows, x, y, ko]) => [rows, x, y + dy, ko]);
const body = (dy = 0, cape = CAPE.hang, capeAt = [2, 12]) => [
  [cape, capeAt[0], capeAt[1] + dy],
  ...up(dy, [[SHIELD_BACK, 6, 13], [TORSO, 10, 11], [HEAD, 6, 0, true]]),
];

export const FRAMES = {
  stand: build([...body(), [LEGS.stand, 11, 21], [ARM.up, 17, 2, true]]),
  run: LEGS.run.map((legs, i) => build([
    ...body(i % 2, CAPE.wind, [-2, 12]),
    [legs, 9, 21],
    ...up(i % 2, [[ARM.low, 18, 13, true]]),
  ])),
  jump: build([...body(0, CAPE.wind, [-2, 12]), [LEGS.jump, 11, 21], [ARM.up, 17, 2, true]]),
  fall: build([...body(0, CAPE.up, [2, 6]), [LEGS.fall, 10, 21], [ARM.up, 17, 2, true]]),
  windup: build([...body(1), [LEGS.stance, 9, 21], [ARM.raised, 4, 3, true]]),
  slash: build([...body(1, CAPE.wind, [-2, 12]), [LEGS.lunge, 8, 21], [ARM.slash, 18, 13, true], [ARC, 17, 2]]),
  thrust: build([...body(2, CAPE.wind, [-2, 13]), [LEGS.lunge, 8, 21], [ARM.thrust, 18, 13, true]]),
  block: build([...up(1, [[CAPE.hang, 2, 12], [TORSO, 10, 11], [HEAD, 6, 0, true]]), [ARM.back, 6, 12, true], [LEGS.stance, 9, 21], [SHIELD_FRONT, 17, 11, true]]),
  victory: build([...body(), [LEGS.stance, 9, 21], [ARM.high, 17, 0, true]]),
  sit: build([...body(3), [LEGS.kneel, 10, 24], [ARM.planted, 18, 18, true]]),
  hurt: build([...body(1, CAPE.up, [2, 7]), [LEGS.fall, 10, 21], [ARM.flail, 17, 9, true]]),
};

// Fallen on his back: helm to the left, visor up, sword dropped beside him.
FRAMES.down = build([[[
  '.++............................',
  '++.####........................',
  '..######......++++++++.........',
  '.##-####.##############++......',
  '.##-####.########-#####.#####..',
  '.##-####.##############.######.',
  '..#####..######.######..###.###',
  '...............................',
  '...##+#+#+#+#+#+#+######.#.....',
], 0, 23]]);

// Hitbox in cells, relative to the anchor (AX, ground).
export const BODY = { left: -6, right: 6, top: 29, head: 21 };

export const BANG = build([[['##', '##', '##', '##', '..', '##'], 14, -9]]);

// ── rifle ───────────────────────────────────────────────────────
// A stamped-steel assault rifle, side view, muzzle to the right.
// 'm' marks the magazine so it can be dropped while reloading.
const RIFLE_ROWS = [
  '................................#...........',
  '...................##..........###..........',
  '..........#############+++++++####..........',
  '#########.#############+++++++#######...###.',
  '#++++++++#####-----####+++++++#############.',
  '#++++++++###--#########+++++++###.......####',
  '#+++++++#######################.............',
  '#+++++###....###..mmmm......................',
  '#++###.......#.#..mmmm......................',
  '###.........###....mmmm.....................',
  '............###.....mmmm....................',
  '...........###.......mmmm...................',
  '......................mmmm..................',
  '.......................mmmm.................',
];
export const RIFLE = build([[RIFLE_ROWS, 0, 0]]);
export const RIFLE_SIZE = [44, RIFLE_ROWS.length];
export const RIFLE_PIVOT = [12, 7]; // where the hand holds the grip
export const RIFLE_MUZZLE = [44, 4];
export const RIFLE_PORT = [17, 3]; // ejection port

// ── the player: a soldier who carries the rifle ────────────────────
// Same grid and anchor as the knight. The gun arm is drawn separately,
// rotated toward the cursor from SHOULDER.
const SOLDIER_HEAD = [
  '...######...',
  '..########..',
  '.##########.',
  '.##########.',
  '#############',
  '..##--##-##.',
  '..#########.',
  '...#######..',
  '....####....',
];

const SOLDIER_TORSO = [
  '....#######..',
  '.##.########.',
  '.##.########.',
  '.##.##-##-##.',
  '.##.##-##-##.',
  '.##.########.',
  '.##.########.',
  '....#######..',
];

const BOOTS = {
  stand: [
    '..######..',
    '..##-###..',
    '..###.###.',
    '..###.###.',
    '..##...##.',
    '..##...##.',
    '..##...##.',
    '..###..###',
    '.####.####',
    '.####.####',
  ],
};

const soldier = (dy, legs, lx, extra = []) => build([
  ...up(dy, [[SOLDIER_TORSO, 8, 12], [SOLDIER_HEAD, 10, 3, true]]),
  [legs, lx, 20],
  ...extra,
]);

export const PLAYER_FRAMES = {
  stand: soldier(0, BOOTS.stand, 9),
  run: LEGS.run.map((legs, i) => soldier(i % 2, legs, 8)),
  jump: soldier(0, LEGS.jump, 9),
  fall: soldier(0, LEGS.fall, 8),
  dash: soldier(2, LEGS.lunge, 6),
  hurt: soldier(1, LEGS.fall, 8),
};
PLAYER_FRAMES.down = build([[[
  '...........................',
  '..####.....................',
  '.######.##########.........',
  '########.##-##-######.####.',
  '.######.#############.#####',
  '..####...####..######..####',
], 2, 26]]);

export const PLAYER_BODY = { left: -5, right: 5, top: 28 };
export const SHOULDER = [16, 14];
