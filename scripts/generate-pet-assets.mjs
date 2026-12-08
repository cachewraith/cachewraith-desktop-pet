/**
 * Generates all original project-owned pixel-art pet assets:
 *   src/assets/pets/<slug>/manifest.json
 *   src/assets/pets/<slug>/thumbnail.png        (idle frame 0, 32x32)
 *   src/assets/pets/<slug>/sprites/<anim>.png   (horizontal 32x32 strips)
 *
 * Zero dependencies: pets are defined as ASCII pixel grids, frames are
 * synthesized (bob, blink, jump, chew, sparkles…) and encoded as PNG with
 * node:zlib. Run: node scripts/generate-pet-assets.mjs
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CANVAS = 32;

// ---------- tiny PNG encoder (same approach as generate-icon.mjs) ----------
const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(rgba, width, height) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- colour ramps ----------
// Every body colour gets a hue-shifted ramp (warm highlight, cool shadow,
// deep hue-tinted outline) instead of flat fills or pure-black lines.
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgbToHsl([r, g, b]) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s = Math.min(1, Math.max(0, s));
  l = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  const hex = (v) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}
/** Move hue `h` toward `target` by up to `amount` degrees (shortest way). */
function shiftHue(h, target, amount) {
  const diff = ((target - h + 540) % 360) - 180;
  return h + Math.sign(diff) * Math.min(Math.abs(diff), amount);
}
const rampCache = new Map();
function ramp(hex) {
  if (rampCache.has(hex)) return rampCache.get(hex);
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  const grey = s < 0.08;
  const r = {
    base: hex,
    hi: hslToHex(grey ? h : shiftHue(h, 55, 12), s + 0.04, Math.min(0.96, l + 0.11)),
    mid: hslToHex(
      grey ? 250 : shiftHue(h, 255, 6),
      grey ? 0.12 : s + 0.02,
      Math.max(0.12, l - 0.07)
    ),
    lo: hslToHex(
      grey ? 250 : shiftHue(h, 255, 11),
      grey ? 0.18 : s + 0.03,
      Math.max(0.1, l - 0.15)
    ),
    out: hslToHex(
      shiftHue(grey ? 255 : h, 262, 26),
      Math.min(0.62, 0.2 + s * 0.5),
      Math.min(0.17, 0.06 + l * 0.12)
    ),
  };
  rampCache.set(hex, r);
  return r;
}

// ---------- frame drawing ----------
class Frame {
  constructor() {
    this.buf = Buffer.alloc(CANVAS * CANVAS * 4);
  }
  set(x, y, hex, alpha = 255) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= CANVAS || y >= CANVAS || !hex) return;
    const [r, g, b] = hexToRgb(hex);
    const i = (y * CANVAS + x) * 4;
    this.buf[i] = r;
    this.buf[i + 1] = g;
    this.buf[i + 2] = b;
    this.buf[i + 3] = alpha;
  }
}

const SHADOW = '#0b0714';
const TEAR = '#7fd8ff';
const SNACK = { crust: '#f2a65a', chip: '#7a3b1e', glint: '#ffe0a8' };

/**
 * Render one frame of a pet.
 *
 * state: { dx, dy, eyes: 'open'|'closed'|'sad', mouth: 'closed'|'open',
 *          tear: number|null, snack: 0-3|null, extras: [[x,y,hex]] }
 *
 * Pipeline: place art → light from the top-left (rim highlight, two-pixel
 * underside shadow) → hue-tinted 1px outline → ground shadow → effects.
 * Characters listed in `pet.flat` (blush, gems, lights…) keep their flat
 * colour so small accents stay crisp.
 */
function renderFrame(pet, state) {
  const frame = new Frame();
  const rows = pet.art;
  const artH = rows.length;
  const artW = Math.max(...rows.map((r) => r.length));
  const dy = state.dy ?? 0;
  const offX = Math.floor((CANVAS - artW) / 2) + (state.dx ?? 0);
  const offY = CANVAS - 3 - artH + dy;
  const flat = pet.flat ?? '';

  /** @type {({ color: string, base: string, kind: string } | null)[]} */
  const grid = new Array(CANVAS * CANVAS).fill(null);
  const at = (x, y) => (x < 0 || y < 0 || x >= CANVAS || y >= CANVAS ? null : grid[y * CANVAS + x]);
  const put = (x, y, cell) => {
    if (x < 0 || y < 0 || x >= CANVAS || y >= CANVAS) return;
    grid[y * CANVAS + x] = cell;
  };
  const isEye = (x, y) => y >= 0 && y < artH && rows[y][x] === 'E';

  let eyeAnchor = null; // bottom-left eye pixel, for tears
  let mouthAnchor = null; // left mouth pixel, for snacks

  for (let y = 0; y < artH; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.' || ch === ' ') continue;
      const cx = offX + x;
      const cy = offY + y;
      if (ch === 'E') {
        if (
          !eyeAnchor ||
          x < eyeAnchor.x - offX ||
          (x === eyeAnchor.x - offX && cy > eyeAnchor.y)
        ) {
          eyeAnchor = { x: cx, y: cy };
        }
        const below = isEye(x, y + 1);
        const above = isEye(x, y - 1);
        const left = row[x - 1] === 'E';
        let color = pet.eyeColor;
        let kind = 'eye';
        if (state.eyes === 'closed') {
          color = below ? pet.cover : pet.lineColor;
          kind = below ? 'body' : 'eye';
        } else if (state.eyes === 'sad' && below && !above) {
          color = pet.cover;
          kind = 'body';
        } else if (!above && !left && state.eyes !== 'sad') {
          color = '#ffffff'; // catchlight
        }
        put(cx, cy, { color, base: pet.cover, kind });
      } else if (ch === 'M') {
        if (!mouthAnchor) mouthAnchor = { x: cx, y: cy };
        const open = state.mouth === 'open';
        put(cx, cy, {
          color: open ? pet.lineColor : pet.cover,
          base: pet.cover,
          kind: open ? 'eye' : 'body',
        });
      } else {
        const color = pet.palette[ch];
        if (!color) throw new Error(`${pet.slug}: art uses "${ch}" which is not in its palette`);
        put(cx, cy, { color, base: color, kind: flat.includes(ch) ? 'flat' : 'body' });
      }
    }
  }

  // Lighting: key light from the top-left.
  const midY = offY + artH / 2;
  const lit = grid.map((cell, i) => {
    if (!cell || cell.kind !== 'body') return cell;
    const x = i % CANVAS;
    const y = Math.floor(i / CANVAS);
    const r = ramp(cell.base);
    let color = cell.color;
    if (!at(x, y + 1)) color = r.lo;
    else if (!at(x, y - 1)) color = r.hi;
    else if (!at(x, y + 2)) color = r.mid;
    else if (!at(x - 1, y) && y < midY) color = r.hi;
    else if (!at(x + 1, y) && y >= midY) color = r.mid;
    return { ...cell, color };
  });

  // Outline: every empty pixel touching the sprite takes the deep tone of
  // its neighbour, which keeps the silhouette readable on any wallpaper.
  for (let y = 0; y < CANVAS; y++) {
    for (let x = 0; x < CANVAS; x++) {
      if (grid[y * CANVAS + x]) continue;
      const n = at(x, y - 1) ?? at(x - 1, y) ?? at(x + 1, y) ?? at(x, y + 1);
      if (n) lit[y * CANVAS + x] = { color: ramp(n.base).out, base: n.base, kind: 'outline' };
    }
  }

  // Ground shadow: shrinks while the pet is airborne.
  const lift = Math.max(0, -dy);
  const half = Math.max(2, Math.round(artW * 0.34) - lift);
  const centre = Math.floor(CANVAS / 2) + (state.dx ?? 0);
  for (let x = centre - half; x < centre + half; x++) {
    if (!lit[31 * CANVAS + x]) frame.set(x, 31, SHADOW, 110);
  }
  for (let x = centre - half + 2; x < centre + half - 2; x++) {
    if (x >= 0 && x < CANVAS && !lit[30 * CANVAS + x]) frame.set(x, 30, SHADOW, 70);
  }

  for (let i = 0; i < lit.length; i++) {
    if (lit[i]) frame.set(i % CANVAS, Math.floor(i / CANVAS), lit[i].color);
  }

  // A tear rolling down from the outer eye.
  if (state.tear != null && eyeAnchor) {
    frame.set(eyeAnchor.x, eyeAnchor.y + 1 + state.tear, TEAR);
    frame.set(eyeAnchor.x, eyeAnchor.y + 2 + state.tear, ramp(TEAR).lo);
  }

  // A cookie held under the mouth that loses a bite every couple of frames.
  if (state.snack != null && mouthAnchor) {
    const sx = mouthAnchor.x;
    const sy = mouthAnchor.y + 2;
    const shape = [
      ['.oo.', 'occo', 'oooo', '.oo.'],
      ['.oo.', 'occ.', 'ooo.', '.oo.'],
      ['.o..', 'oc..', 'oo..', '....'],
      ['....', 'o...', '....', '....'],
    ][state.snack];
    shape.forEach((row, yy) =>
      [...row].forEach((ch, xx) => {
        if (ch === '.') return;
        const color = ch === 'c' ? SNACK.chip : yy === 0 && xx < 2 ? SNACK.glint : SNACK.crust;
        frame.set(sx - 1 + xx, sy + yy, color);
      })
    );
  }

  for (const [x, y, hex] of state.extras ?? []) {
    frame.set(x, y, hex);
  }
  return frame;
}

// Small pixel glyphs / particles used by the animation synthesizer.
function zGlyph(x, y, color) {
  return [
    [x, y, color],
    [x + 1, y, color],
    [x + 2, y, color],
    [x + 1, y + 1, color],
    [x, y + 2, color],
    [x + 1, y + 2, color],
    [x + 2, y + 2, color],
  ];
}
function sparkle(x, y, color) {
  return [
    [x, y, color],
    [x - 1, y, color],
    [x + 1, y, color],
    [x, y - 1, color],
    [x, y + 1, color],
  ];
}

/** Build every animation for a pet as arrays of Frame states. */
function buildAnimations(pet) {
  const spark = pet.particleColors;
  const s = (i) => spark[i % spark.length];
  const anims = {};

  anims.idle = {
    frameRate: 5,
    frames: [
      { dy: 0, eyes: 'open' },
      { dy: -1, eyes: 'open' },
      { dy: -1, eyes: 'open' },
      { dy: 0, eyes: 'closed' },
    ],
  };
  anims.walk = {
    frameRate: 8,
    frames: [0, 1, 1, 0, -1, -1].map((dx, i) => ({
      dx,
      dy: i % 3 === 1 ? -1 : 0,
      eyes: 'open',
    })),
  };
  anims.sleep = {
    frameRate: 3,
    frames: [0, 1, 2, 3].map((i) => ({
      dy: 1 + (i > 1 ? 1 : 0),
      eyes: 'closed',
      extras: zGlyph(23, 4 - i, '#cdd9ff'),
    })),
  };
  anims.happy = {
    frameRate: 8,
    frames: [0, -3, -6, -6, -3, 0].map((dy, i) => ({
      dy,
      eyes: 'open',
      mouth: i >= 1 && i <= 4 ? 'open' : 'closed',
    })),
  };
  anims.sad = {
    frameRate: 4,
    frames: [1, 2, 2, 1].map((dy, i) => ({
      dy,
      eyes: 'sad',
      tear: i === 1 || i === 2 ? i - 1 : null,
    })),
  };
  anims.hungry = {
    frameRate: 5,
    frames: [-1, 0, 1, 0].map((dx) => ({ dx, eyes: 'open', mouth: 'open' })),
  };
  anims.eat = {
    frameRate: 7,
    frames: [0, 1, 2, 3, 4, 5].map((i) => ({
      dy: i % 2,
      eyes: i === 3 ? 'closed' : 'open',
      mouth: i % 2 === 0 ? 'open' : 'closed',
      snack: i < 4 ? i : null,
    })),
  };
  anims.talk = {
    frameRate: 8,
    frames: [0, 1, 2, 3, 4, 5].map((i) => ({
      dy: i === 2 || i === 3 ? -1 : 0,
      eyes: 'open',
      mouth: i % 2 === 0 ? 'open' : 'closed',
    })),
  };
  anims.celebrate = {
    frameRate: 9,
    frames: [0, -4, -7, -7, -4, 0, -2, 0].map((dy, i) => ({
      dy,
      eyes: 'open',
      mouth: 'open',
      extras: [
        ...sparkle(4 + ((i * 3) % 8), 6 + ((i * 2) % 6), s(i)),
        ...sparkle(26 - ((i * 2) % 7), 5 + ((i * 3) % 7), s(i + 1)),
        ...sparkle(8 + ((i * 5) % 16), 2 + (i % 3), s(i + 2)),
      ],
    })),
  };
  return anims;
}

// ---------- the twelve original pets ----------
// Art legend: '.' transparent, 'E' eyes, 'M' mouth, other chars per palette.
const PETS = [
  {
    slug: 'cachewraith',
    number: 1,
    name: 'CacheWraith',
    description: 'A friendly purple cache ghost that haunts your taskbar.',
    lore: 'Born in a forgotten browser cache, CacheWraith chose companionship over hauntings. It tidies stray bits while you work.',
    personality: 'Playful, supportive and a little mischievous.',
    category: 'ghost',
    rarity: 'common',
    tags: ['ghost', 'classic', 'starter'],
    featured: true,
    new: false,
    free: true,
    defaultUnlocked: true,
    cover: '#c3afff',
    lineColor: '#22163f',
    eyeColor: '#22163f',
    particle: 'spark',
    particleColors: ['#9d8cff', '#4fd8ff', '#ffd166'],
    effects: { glowColor: '#4fd8ff', idleFloatAmount: 4, idleFloatSpeed: 1.4 },
    palette: { p: '#c3afff', c: '#5ef2e6', b: '#ff8fc8' },
    flat: 'cb',
    art: [
      '...........c........',
      '..........cc........',
      '........pppcpp......',
      '......pppppppppp....',
      '.....pppppppppppp...',
      '....pppppppppppppp..',
      '...pppppppppppppppp.',
      '...ppppEEppppEEpppp.',
      '...ppppEEppppEEpppp.',
      '...ppppEEppppEEpppp.',
      '...pbbppppMMppppbbp.',
      '..pppppppppppppppppp',
      '...pppppppppppppppp.',
      '...ppppppppppppppppp',
      '....ppp.pppppp.ppppp',
      '.....p...pppp...pppp',
      '..................pp',
    ],
    dialogue: {
      greeting: ["I'm awake. What are we building today?", 'Boo! …Sorry, ghost habits.'],
      clicked: ['Boo! 👻', 'The cache spirits approve.', "You've got this."],
      hungry: ['My ectoplasm is rumbling…', 'A byte-sized snack would be lovely.'],
      fed: ['Nom nom… ✨', 'Delicious data!'],
      happy: ['Cozy taskbar, best taskbar.', 'Hehe~'],
      sleeping: ['zzz… defragmenting dreams…'],
      celebrating: ['Cache cleared! Confetti time!'],
    },
  },
  {
    slug: 'byte-bunny',
    number: 2,
    name: 'ByteBunny',
    description: 'A small cyber rabbit with signal-antenna ears.',
    lore: 'ByteBunny hopped out of a lossless archive. Its ears twitch whenever packets fly by.',
    personality: 'Energetic, curious and endlessly optimistic.',
    category: 'animal',
    rarity: 'common',
    tags: ['rabbit', 'cyber', 'starter'],
    featured: false,
    new: false,
    free: true,
    defaultUnlocked: true,
    cover: '#eef0ff',
    lineColor: '#262344',
    eyeColor: '#262344',
    particle: 'pixel',
    particleColors: ['#7fa8ff', '#e8ecff', '#4fd8ff'],
    effects: { glowColor: '#7fa8ff', idleFloatAmount: 1, idleFloatSpeed: 2 },
    palette: { w: '#eef0ff', i: '#ffb3d6', a: '#5ef2e6', n: '#ff7fae', b: '#ffc2dc' },
    flat: 'ianb',
    art: [
      '.....aa.............',
      '....wwww......wwww..',
      '....wiiw....wwwiiw..',
      '....wiiw...wwiiww...',
      '....wiiw..wwiww.....',
      '....wwww.wwww.......',
      '...wwwwwwwwwwwww....',
      '..wwwwwwwwwwwwwwww..',
      '..wwwEEwwwwwwEEwww..',
      '..wwwEEwwwwwwEEwww..',
      '..wbbwwwwnnwwwwbbw..',
      '..wwwwwwwMMwwwwwww..',
      '...wwwwwwwwwwwwww...',
      '..wwwwwwwwwwwwwwwww.',
      '..wwwwwwwwwwwwwwwwww',
      '...wwwwwwwwwwwwwwww.',
      '...www..wwww..www...',
    ],
    dialogue: {
      greeting: ['*ears perk up* New packets incoming!', 'Hop hop! Ready to build?'],
      clicked: ['Boing!', '*happy ear wiggle*', 'Ping received!'],
      hungry: ['Carrot bits, please. Literal bits.', 'My battery-tummy is low…'],
      fed: ['Crunchy! Thank you!', '*nibbles happily*'],
      happy: ['Everything is downloading smoothly!', 'Wheee!'],
      sleeping: ['zzz… hopping through dreams…'],
      celebrating: ['Triple hop! We did it!'],
    },
  },
  {
    slug: 'null-cat',
    number: 3,
    name: 'NullCat',
    description: 'A black pixel cat with glowing cyan eyes.',
    lore: 'NullCat lives in the space between defined variables. It sees everything and comments on very little.',
    personality: 'Observant, dryly funny and quietly supportive.',
    category: 'animal',
    rarity: 'rare',
    tags: ['cat', 'dark', 'mysterious'],
    featured: true,
    new: false,
    free: true,
    defaultUnlocked: false,
    cover: '#2c2944',
    lineColor: '#5ef2e6',
    eyeColor: '#5ef2e6',
    particle: 'pixel',
    particleColors: ['#4fd8ff', '#23233a', '#8fa0e0'],
    effects: {
      glowColor: '#4fd8ff',
      shadowColor: '#101020',
      idleFloatAmount: 1,
      idleFloatSpeed: 1,
    },
    palette: { d: '#2c2944', k: '#ff8fc8', r: '#ff5a7a', y: '#ffd166' },
    flat: 'kry',
    art: [
      '..d.........d.......',
      '..dd.......dd.......',
      '..dkd.....dkd.......',
      '..dkdd...ddkd.......',
      '..ddddddddddd.......',
      '.ddddddddddddd......',
      '.ddEEddddddEEdd.....',
      '.ddEEddddddEEdd.....',
      '.dddddddkdddddd.....',
      '..ddddddMddddd....dd',
      '...ddrrryrrrdd.....d',
      '..dddddddddddd....dd',
      '..ddddddddddddd..dd.',
      '..dddddddddddddddd..',
      '..ddddddddddddddd...',
      '..dddd.ddddd.dddd...',
    ],
    dialogue: {
      greeting: ['…oh. You’re here. Acceptable.', '*stares meaningfully*'],
      clicked: ['*slow blink of approval*', 'I permit this.', 'Undefined behavior. I like it.'],
      hungry: ['The void requires kibble.', 'Feed me or face judgmental staring.'],
      fed: ['*purrs in hexadecimal*', 'Adequate. Continue.'],
      happy: ['This pleases the null.', '*tail curls contentedly*'],
      sleeping: ['zzz… (even asleep, it judges)'],
      celebrating: ['A rare display of enthusiasm.'],
    },
  },
  {
    slug: 'ping-pup',
    number: 4,
    name: 'PingPup',
    description: 'A cheerful network puppy that fetches every packet.',
    lore: 'PingPup answers every ping with a wag. Latency has never been this adorable.',
    personality: 'Loyal, bouncy and eager to please.',
    category: 'animal',
    rarity: 'common',
    tags: ['dog', 'network', 'starter'],
    featured: false,
    new: false,
    free: true,
    defaultUnlocked: true,
    cover: '#e8c08e',
    lineColor: '#2b1a12',
    eyeColor: '#2b1a12',
    particle: 'star',
    particleColors: ['#ffd166', '#e0b98a', '#4fd8ff'],
    effects: { glowColor: '#ffd166', idleFloatAmount: 1, idleFloatSpeed: 2.2 },
    palette: { p: '#e8c08e', b: '#9a6a3e', s: '#c8925a', n: '#2b1a12', t: '#ff7f9a', c: '#5ef2e6' },
    flat: 'ntc',
    art: [
      '....pppppppppppp....',
      '..bppppppppppppppb..',
      '.bbppppppppppppppbb.',
      '.bbpssEEppppppEEpbb.',
      '.bbpssEEppppppEEpbb.',
      '.bbpsssppppppppppbb.',
      '.bb.pppppnnppppp.bb.',
      '.b..ppppMMMMpppp..b.',
      '.....pppptttppp.....',
      '....cccccccccccc....',
      '...ppppcppppppppp.b.',
      '..ppppppppppppppppbb',
      '..ppppppppppppppppb.',
      '..pppppppppppppppp..',
      '..ppp..pppppp..ppp..',
    ],
    dialogue: {
      greeting: ['*excited tail wag* You’re back!', 'Woof! 0ms response time!'],
      clicked: ['*happy bark*', 'Again! Again!', '*rolls over*'],
      hungry: ['*sad puppy eyes at the treat jar*', 'Snack request timed out…'],
      fed: ['*chomp chomp* Best day ever!', 'Woof! Thank you!'],
      happy: ['Everything is fetchable!', '*zoomies*'],
      sleeping: ['zzz… *paws twitch, chasing packets*'],
      celebrating: ['WOOF WOOF! Victory zoomies!'],
    },
  },
  {
    slug: 'stack-bot',
    number: 5,
    name: 'StackBot',
    description: 'A tiny orange utility robot with status lights.',
    lore: 'Assembled from leftover CI runners, StackBot lives to help. Its lights blink green when your builds pass.',
    personality: 'Precise, earnest and secretly sentimental.',
    category: 'robot',
    rarity: 'uncommon',
    tags: ['robot', 'utility', 'starter'],
    featured: false,
    new: true,
    free: true,
    defaultUnlocked: true,
    cover: '#1d2a3a',
    lineColor: '#5cf2a0',
    eyeColor: '#5cf2a0',
    particle: 'pixel',
    particleColors: ['#20e0a0', '#f0a050', '#4fd8ff'],
    effects: { glowColor: '#20e0a0', idleFloatAmount: 0, idleFloatSpeed: 1 },
    palette: {
      o: '#f0a050',
      a: '#c4cad8',
      g: '#5cf2a0',
      r: '#ff6b6b',
      t: '#3a3a4a',
      l: '#ffe08a',
      S: '#1d2a3a',
    },
    flat: 'Sgrl',
    art: [
      '.........l..........',
      '.........a..........',
      '.......aaaaa........',
      '...oooooooooooooo...',
      '..oooooooooooooooo..',
      '..ooSSSSSSSSSSSSoo..',
      '..ooSSEESSSSEESSoo..',
      '..ooSSEESSSSEESSoo..',
      '..ooSSSSSMMSSSSSoo..',
      '..ooSSSSSSSSSSSSoo..',
      '..oooooooooooooooo..',
      '...oooooooooooooo...',
      '.a..aaaaaaaaaaaa..a.',
      '.aa.agaraaaagara.aa.',
      '..a.aaaaaaaaaaaa.a..',
      '....tttttttttttt....',
      '...tt.tt.tt.tt.tt...',
    ],
    dialogue: {
      greeting: ['StackBot online. All systems nominal.', 'Boot complete. Hello, operator.'],
      clicked: ['Interaction logged. Warmth levels rising.', 'Beep! (that means thank you)'],
      hungry: [
        'Fuel cells at 12%. Requesting snacks.',
        'Energy low. Deploying puppy-eye subroutine.',
      ],
      fed: ['Recharging… delicious.', 'Fuel accepted. Efficiency +8%.'],
      happy: ['Status lights: all green!', 'Emotional subroutines report: joy.'],
      sleeping: ['Entering low-power mode… zzz…'],
      celebrating: ['BUILD PASSED! Confetti protocol engaged!'],
    },
  },
  {
    slug: 'glitch-slime',
    number: 6,
    name: 'GlitchSlime',
    description: 'A color-shifting digital slime that wobbles happily.',
    lore: 'A rendering bug that gained sentience and decided to be delightful instead of fixed.',
    personality: 'Chaotic, cheerful and full of surprises.',
    category: 'slime',
    rarity: 'rare',
    tags: ['slime', 'glitch', 'colorful'],
    featured: false,
    new: true,
    free: true,
    defaultUnlocked: false,
    cover: '#6ee68f',
    lineColor: '#173a26',
    eyeColor: '#173a26',
    particle: 'pixel',
    particleColors: ['#66e08a', '#e066d8', '#4fd8ff', '#ffd166'],
    effects: { glowColor: '#66e08a', idleFloatAmount: 2, idleFloatSpeed: 2.4, glitch: true },
    palette: { g: '#6ee68f', m: '#e066d8', c: '#4fd8ff' },
    flat: 'mc',
    art: [
      '.........m..........',
      '.......gggg.........',
      '.....gggggggg.......',
      '....gggggggggggc....',
      '...gggggggggggggg...',
      '..gggggggggggggggg..',
      '..gggEEggggggEEggg..',
      '.cgggEEggggggEEgggm.',
      '..ggggggggMMgggggg..',
      '.gggggggggggggggggg.',
      '.ggggggggggggggggggm',
      '.gggggggggggggggggg.',
      '..gggggggggggggggg..',
      '..ggg.gggg..gggggg..',
      '...g...gg....g..g...',
    ],
    dialogue: {
      greeting: ['blorp! h̸e̷l̶l̷o̴ friend!', '*wobbles in greeting*'],
      clicked: ['*jiggles delightedly*', 'squish!', 'b̷l̶o̸r̷p̶?'],
      hungry: ['tummy.exe has stopped respo̶n̸d̷i̶ng…', '*hungry wobble*'],
      fed: ['*absorbs snack* yummm!', 'blorp blorp blorp!'],
      happy: ['*vibrates in six colors*', 'happiness overflow!'],
      sleeping: ['zzz… *melts into a calm puddle*'],
      celebrating: ['*explodes into confetti pixels and reassembles*'],
    },
  },
  {
    slug: 'ember-fox',
    number: 7,
    name: 'EmberFox',
    description: 'A small fire fox with a flame-tipped tail.',
    lore: 'EmberFox curled up inside an overheating GPU and absorbed its warmth. Now it keeps your desktop cozy instead.',
    personality: 'Warm, spirited and fiercely encouraging.',
    category: 'elemental',
    rarity: 'epic',
    tags: ['fox', 'fire', 'elemental'],
    featured: true,
    new: false,
    free: true,
    defaultUnlocked: false,
    cover: '#f08a50',
    lineColor: '#3e140b',
    eyeColor: '#3e140b',
    particle: 'spark',
    particleColors: ['#ffd166', '#ff8a50', '#ff5a3a'],
    effects: {
      glowColor: '#ff8a50',
      idleFloatAmount: 1,
      idleFloatSpeed: 1.8,
      ambientParticle: 'spark',
    },
    palette: { f: '#f08a50', d: '#5a2414', w: '#fff0dc', y: '#ffd166', r: '#ff5a3a', k: '#2b0f08' },
    flat: 'yrk',
    art: [
      '..d..........d..........',
      '..dd........dd..........',
      '..dfd......dfd..........',
      '..ffff....ffff.......y..',
      '..ffffffffffff......yy..',
      '.ffffffffffffff....yry..',
      '.ffEEffffffEEff...yrry..',
      '.ffEEffffffEEff..yrrry..',
      '.wwwwffffffwwww..yrrry..',
      '..wwwwwkkwwwww...rrrf...',
      '...wwwwMMwwww...rrff....',
      '..ffffwwwwwwfff.fff.....',
      '..fffffwwwwfffffff......',
      '..ffffffffffffff........',
      '..ffd.ffffff.dff........',
    ],
    dialogue: {
      greeting: ['*tail flame flickers brightly* Hello!', 'The hearth is lit. Let’s create.'],
      clicked: ['*warm nuzzle*', 'Careful — toasty!', '*happy crackle*'],
      hungry: ['My inner flame needs kindling…', '*stomach growls like embers*'],
      fed: ['*happy crackling sounds*', 'Mmm, fuel for the fire!'],
      happy: ['Burning bright today!', '*tail flame does a little dance*'],
      sleeping: ['zzz… *embers glow softly*'],
      celebrating: ['*erupts in celebratory sparks!*'],
    },
  },
  {
    slug: 'moss-munch',
    number: 8,
    name: 'MossMunch',
    description: 'A tiny forest creature covered in soft moss.',
    lore: 'MossMunch grew on an old server that was never rebooted. It brings the calm of a forest floor to your desktop.',
    personality: 'Gentle, patient and quietly wise.',
    category: 'nature',
    rarity: 'uncommon',
    tags: ['nature', 'moss', 'cozy'],
    featured: false,
    new: false,
    free: true,
    defaultUnlocked: false,
    cover: '#7ac06a',
    lineColor: '#1f3518',
    eyeColor: '#1f3518',
    particle: 'leaf',
    particleColors: ['#9ae07a', '#5a9a4a', '#c8e8a0'],
    effects: {
      glowColor: '#9ae07a',
      idleFloatAmount: 1,
      idleFloatSpeed: 0.9,
      ambientParticle: 'leaf',
    },
    palette: { m: '#7ac06a', D: '#4f9440', s: '#a8ec7e', t: '#8a6a4a', f: '#ffd0e8', y: '#ffd166' },
    flat: 'fy',
    art: [
      '........ss..........',
      '.......ssss.ff......',
      '........tt.fyf......',
      '........t...f.......',
      '.....mmmmmmmmmm.....',
      '....mmDmmmmmmDmmm...',
      '...mmmmmmmmmmmmmmm..',
      '..mmDmmmmmmmmmmmDmm.',
      '..mmmmEEmmmmmEEmmmm.',
      '..mmmmEEmmmmmEEmmmm.',
      '..mmmmmmmMMMmmmmmmm.',
      '..mDmmmmmmmmmmmmDmm.',
      '...mmmmmmmmmmmmmmm..',
      '....mm..mmmmm..mm...',
    ],
    dialogue: {
      greeting: ['*rustles softly* …hello.', 'The forest says good day.'],
      clicked: ['*soft mossy squish*', '…that was nice.', '*a tiny sprout wiggles*'],
      hungry: ['…could use some sunlight and snacks.', '*photosynthesis intensifies hopefully*'],
      fed: ['*munch munch munch* …thank you.', 'Nutrients absorbed. Growing happily.'],
      happy: ['*blooms a tiny flower*', 'The moss is content.'],
      sleeping: ['zzz… *dew settles gently*'],
      celebrating: ['*sheds celebratory leaves!*'],
    },
  },
  {
    slug: 'lunar-moth',
    number: 9,
    name: 'LunarMoth',
    description: 'A floating moon moth that drifts on starlight.',
    lore: 'LunarMoth navigated to your screen by mistaking it for the moon. It decided to stay anyway.',
    personality: 'Dreamy, serene and softly poetic.',
    category: 'fantasy',
    rarity: 'epic',
    tags: ['moth', 'moon', 'dreamy'],
    featured: false,
    new: true,
    free: true,
    defaultUnlocked: false,
    cover: '#efe6c8',
    lineColor: '#3a3050',
    eyeColor: '#3a3050',
    particle: 'star',
    particleColors: ['#e8e0ff', '#b8a8ff', '#4fd8ff'],
    effects: {
      glowColor: '#b8a8ff',
      idleFloatAmount: 5,
      idleFloatSpeed: 1.1,
      ambientParticle: 'star',
    },
    palette: { w: '#d8d0f0', v: '#8f7fd0', p: '#efe6c8', c: '#ffffff', a: '#6b5a8f' },
    flat: 'va',
    art: [
      '....a............a....',
      '.....a..........a.....',
      '......a........a......',
      '.wwww..a.pppp.a..wwww.',
      'wwwwww..pppppp..wwwwww',
      'wwvvwwwpppppppppwwvvww',
      'wvvvvwwppEEppEEppwvvvw',
      'wwvvwwwppEEppEEppwwvvw',
      'wwwwwwwppppMMppppwwwww',
      '.wwwwwwcccccccccwwwww.',
      '..wwww.ccppppcc.wwww..',
      '...wvw..pppppp..wvw...',
      '....ww...pppp...ww....',
      '..........pp..........',
    ],
    dialogue: {
      greeting: ['*drifts down gently* …the moon sends greetings.', 'Starlight suits you tonight.'],
      clicked: ['*wings shimmer*', '…soft.', '*leaves a trail of moon dust*'],
      hungry: ['…even moths need moonberries.', '*flutters toward the snack drawer*'],
      fed: ['*sips delicately* …lovely.', 'Sweet as starlight.'],
      happy: ['*glows with quiet joy*', 'The night is beautiful, and so is this.'],
      sleeping: ['zzz… *wings fold like petals*'],
      celebrating: ['*scatters moon sparkles everywhere*'],
    },
  },
  {
    slug: 'orbit-orb',
    number: 10,
    name: 'OrbitOrb',
    description: 'A small floating alien companion with its own ring.',
    lore: 'OrbitOrb escaped a screensaver in the late 2000s and has been happily orbiting desktops ever since.',
    personality: 'Curious, bubbly and endearingly literal.',
    category: 'space',
    rarity: 'rare',
    tags: ['space', 'alien', 'orb'],
    featured: false,
    new: false,
    free: true,
    defaultUnlocked: false,
    cover: '#5ad0c8',
    lineColor: '#0f3434',
    eyeColor: '#0f3434',
    particle: 'star',
    particleColors: ['#5ad0c8', '#ffd166', '#e8e0ff'],
    effects: { glowColor: '#5ad0c8', idleFloatAmount: 4, idleFloatSpeed: 1.6 },
    palette: { o: '#5ad0c8', r: '#e8b866', l: '#e6fffb' },
    flat: 'rl',
    art: [
      '.......oooooo.......',
      '.....oolloooooo.....',
      '....oolooooooooo....',
      '...oooooooooooooo...',
      '...ooEEooooooEEoo...',
      'rr.ooEEooooooEEoo.rr',
      '.rrrrrrrrrrrrrrrrrr.',
      '...ooooooMMoooooo...',
      '....oooooooooooo....',
      '.....oooooooooo.....',
      '.......oooooo.......',
    ],
    dialogue: {
      greeting: ['*descends from orbit* Greetings, surface friend!', 'Orbital check-in: hello!'],
      clicked: ['*spins ring excitedly*', 'Contact! Delightful!', '*wobbles in zero-g*'],
      hungry: ['Requesting space snacks. Any snacks. Please.', 'Fuel reserves: dramatically low.'],
      fed: [
        '*absorbs snack through ring* Fascinating AND delicious!',
        'Yum! Earth food is superior.',
      ],
      happy: ['*orbits its own happiness*', 'All systems: joyful!'],
      sleeping: ['zzz… *ring rotates slowly*'],
      celebrating: ['*launches celebratory mini-comets!*'],
    },
  },
  {
    slug: 'frost-fang',
    number: 11,
    name: 'FrostFang',
    description: 'A small ice wolf with tiny crystal fangs.',
    lore: 'FrostFang was the coolest process on a frozen machine. It thawed just enough to make friends.',
    personality: 'Calm, protective and secretly playful.',
    category: 'elemental',
    rarity: 'epic',
    tags: ['wolf', 'ice', 'elemental'],
    featured: false,
    new: false,
    free: true,
    defaultUnlocked: false,
    cover: '#a8d8f0',
    lineColor: '#14304a',
    eyeColor: '#14304a',
    particle: 'snow',
    particleColors: ['#e8f4ff', '#a8d8f0', '#4fd8ff'],
    effects: {
      glowColor: '#a8d8f0',
      idleFloatAmount: 1,
      idleFloatSpeed: 1.2,
      ambientParticle: 'snow',
    },
    palette: { i: '#a8d8f0', w: '#f2faff', c: '#6ff0ff', d: '#6aa8d0', n: '#14304a' },
    flat: 'cn',
    art: [
      '.......c....c..........',
      '..i...ccc..ccc...i.....',
      '..ii...c....c...ii.....',
      '..idi..........idi.....',
      '..iiiiiiiiiiiiiiii.....',
      '.iiiiiiiiiiiiiiiiii....',
      '.iiiEEiiiiiiiiEEiii....',
      '.iiiEEiiiiiiiiEEiii....',
      '.iiiwwwwwiiwwwwwiii....',
      '..iiwwwwnnnnwwwwii.....',
      '...iwwwMMMMMMwwwi.....i',
      '....wwwwwwwwwwww....iii',
      '..iiiwwwwwwwwwwiii.iii.',
      '..iiiiiwwwwwwiiiiiiii..',
      '..iiiiiiiiiiiiiiiii....',
      '..iid.iiiiiiiii.dii....',
    ],
    dialogue: {
      greeting: ['*breath fogs the screen slightly* Greetings.', 'The pack is assembled.'],
      clicked: ['*dignified tail wag*', '*cool nuzzle*', 'Hm. Acceptable warmth.'],
      hungry: ['The hunt for snacks begins…', '*stares at the fridge from afar*'],
      fed: ['*crunches appreciatively*', 'The pack eats well tonight.'],
      happy: ['*serene wolf smile*', 'All is well in the tundra.'],
      sleeping: ['zzz… *curled in a perfect frost circle*'],
      celebrating: ['*triumphant howl! snow everywhere!*'],
    },
  },
  {
    slug: 'rune-owl',
    number: 12,
    name: 'RuneOwl',
    description: 'A magical owl inscribed with softly glowing runes.',
    lore: 'RuneOwl studied at the great Library of Deprecated Docs. It knows answers to questions not yet asked.',
    personality: 'Wise, warm and delightfully cryptic.',
    category: 'fantasy',
    rarity: 'legendary',
    tags: ['owl', 'magic', 'runes'],
    featured: true,
    new: true,
    free: true,
    defaultUnlocked: false,
    cover: '#e2d6f5',
    lineColor: '#2a1a40',
    eyeColor: '#ffd166',
    particle: 'spark',
    particleColors: ['#ffd166', '#b8a8ff', '#4fd8ff'],
    effects: { glowColor: '#b8a8ff', idleFloatAmount: 2, idleFloatSpeed: 1.0 },
    palette: { h: '#8a70b8', f: '#e2d6f5', b: '#ffb066', r: '#ffd166', w: '#6a5498' },
    flat: 'rb',
    art: [
      '..hh..............hh..',
      '..hhh............hhh..',
      '...hhhhhhhhhhhhhhhh...',
      '..hhffffffhhffffffhh..',
      '..hfffEEfffffEEffffh..',
      '..hfffEEfffffEEffffh..',
      '..hhfffffhbbhfffffhh..',
      '..whhhhhhhbbhhhhhhhw..',
      '..wwhhhhhhMMhhhhhhww..',
      '..wwhhhhhhrrhhhhhhww..',
      '..wwhhhhhrhhrhhhhhww..',
      '..wwhhhhhhrrhhhhhhww..',
      '...wwhhhhhhhhhhhhww...',
      '....hhhhhhhhhhhhhh....',
      '......bb......bb......',
    ],
    dialogue: {
      greeting: [
        'Hoo. You arrive precisely when expected.',
        'The runes foretold a productive day.',
      ],
      clicked: [
        '*runes pulse warmly*',
        'Hoo hoo. Wisdom appreciates attention.',
        'You seek… head pats. Granted.',
      ],
      hungry: ['Even ancient wisdom requires snacks.', 'The prophecy speaks of… dinner.'],
      fed: ['*hoots gratefully*', 'A feast worthy of the old library.'],
      happy: ['The runes glow brighter today.', 'Hoo! Joy is the oldest magic.'],
      sleeping: ['zzz… *dreams in forgotten languages*'],
      celebrating: ['*runes flare in triumphant gold!*'],
    },
  },
];

// ---------- emit everything ----------
const here = dirname(fileURLToPath(import.meta.url));
const petsRoot = join(here, '..', 'src', 'assets', 'pets');
const ANIMATION_NAMES = [
  'idle',
  'walk',
  'sleep',
  'happy',
  'sad',
  'hungry',
  'eat',
  'talk',
  'celebrate',
];

for (const pet of PETS) {
  const dir = join(petsRoot, pet.slug);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'sprites'), { recursive: true });

  const anims = buildAnimations(pet);
  const manifestAnimations = {};

  for (const name of ANIMATION_NAMES) {
    const anim = anims[name];
    const frames = anim.frames.map((state) => renderFrame(pet, state));
    const sheet = Buffer.alloc(CANVAS * frames.length * CANVAS * 4);
    // Compose the horizontal strip.
    for (let f = 0; f < frames.length; f++) {
      for (let y = 0; y < CANVAS; y++) {
        frames[f].buf.copy(
          sheet,
          (y * CANVAS * frames.length + f * CANVAS) * 4,
          y * CANVAS * 4,
          (y + 1) * CANVAS * 4
        );
      }
    }
    writeFileSync(
      join(dir, 'sprites', `${name}.png`),
      encodePng(sheet, CANVAS * frames.length, CANVAS)
    );
    manifestAnimations[name] = {
      name,
      asset: `sprites/${name}.png`,
      frameWidth: CANVAS,
      frameHeight: CANVAS,
      frameCount: frames.length,
      frameRate: anim.frameRate,
      loop: true,
      scale: 5,
      anchorX: 0.5,
      anchorY: 1,
    };
  }

  // Thumbnail = idle frame 0.
  writeFileSync(
    join(dir, 'thumbnail.png'),
    encodePng(renderFrame(pet, anims.idle.frames[0]).buf, CANVAS, CANVAS)
  );

  const manifest = {
    id: pet.slug,
    number: pet.number,
    name: pet.name,
    slug: pet.slug,
    description: pet.description,
    lore: pet.lore,
    personality: pet.personality,
    category: pet.category,
    rarity: pet.rarity,
    tags: pet.tags,
    featured: pet.featured,
    new: pet.new,
    free: pet.free,
    defaultUnlocked: pet.defaultUnlocked,
    thumbnail: 'thumbnail.png',
    animations: manifestAnimations,
    effects: {
      celebrationParticle: pet.particle,
      particleColors: pet.particleColors,
      ...pet.effects,
    },
    dialogue: pet.dialogue,
  };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`generated ${pet.slug}`);
}
console.log(`done: ${PETS.length} pets → ${petsRoot}`);
