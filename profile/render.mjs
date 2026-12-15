import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as simpleIcons from 'simple-icons';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const cfg = JSON.parse(readFileSync(path.join(here, 'config.json'), 'utf8'));
const dataPath = path.join(here, 'data', 'github.json');
const real = existsSync(dataPath) ? JSON.parse(readFileSync(dataPath, 'utf8')) : null;
const cardsDir = path.join(here, 'cards');
mkdirSync(cardsDir, { recursive: true });

// ---------- themes ----------
const THEMES = {
  light: {
    bg: '#F4F8FD', border: '#CFDCEC', text: '#0B1626', text2: '#55698A',
    lv: ['#E1EAF6', '#B7CDEE', '#7EA6E2', '#1F6FEB', '#0B3D91'],
  },
  dark: {
    bg: '#0A1019', border: '#1A2A3E', text: '#EEF4FB', text2: '#8FA3C2',
    lv: ['#0F1C2E', '#12305A', '#1A4F9C', '#2F81F7', '#79B8FF'],
  },
};
const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbToHex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
function ramp(stops, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * (stops.length - 1);
    const a = Math.floor(t), b = Math.min(stops.length - 1, a + 1), f = t - a;
    const ca = hexToRgb(stops[a]), cb = hexToRgb(stops[b]);
    out.push(rgbToHex(ca.map((v, k) => v + (cb[k] - v) * f)));
  }
  return out;
}
const lum = (hex) => { const [r, g, b] = hexToRgb(hex); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const f1 = (n) => Math.round(n * 100) / 100;
const fmt = (n) => (n >= 10000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : n.toLocaleString('en-US'));

const fontDir = path.join(root, 'node_modules/@fontsource/jetbrains-mono/files');
const fontFiles = {
  400: readFileSync(path.join(fontDir, 'jetbrains-mono-latin-400-normal.woff2')),
  700: readFileSync(path.join(fontDir, 'jetbrains-mono-latin-700-normal.woff2')),
};

// Keyframes shared by all cards. Elements rest in their finished state;
// the animation only plays the build, hold, clear loop.
function baseCss(T) {
  return `
text{font-family:'JB',monospace}
.a{animation:pop ${T}s ease-out infinite backwards;transform-box:fill-box;transform-origin:center}
.f{animation:fade ${T}s ease-out infinite backwards}
.d{animation:drop ${T}s cubic-bezier(.3,1.4,.5,1) infinite backwards;transform-box:fill-box;transform-origin:center}
.fl{animation:flip ${T}s ease-out infinite backwards;transform-box:fill-box;transform-origin:center}
.g{animation:grow ${T}s ease-out infinite backwards;transform-box:fill-box;transform-origin:top center}
.w{animation:wipe ${T}s steps(24,end) infinite backwards;transform-box:fill-box;transform-origin:left center}
@keyframes pop{0%{opacity:0;transform:scale(.2)}3%{opacity:1;transform:scale(1.1)}5%{transform:scale(1)}90%{opacity:1;transform:scale(1)}97%,100%{opacity:0;transform:scale(.2)}}
@keyframes fade{0%{opacity:0}4%{opacity:1}90%{opacity:1}97%,100%{opacity:0}}
@keyframes drop{0%{opacity:0;transform:translateY(-60px)}5%{opacity:1;transform:translateY(0)}90%{opacity:1;transform:translateY(0)}97%,100%{opacity:0;transform:translateY(0)}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}5%{opacity:1;transform:scaleX(1)}90%{opacity:1;transform:scaleX(1)}97%,100%{opacity:0;transform:scaleX(0)}}
@keyframes grow{0%{opacity:0;transform:scaleY(0)}12%{opacity:1;transform:scaleY(1)}90%{opacity:1;transform:scaleY(1)}97%,100%{opacity:0;transform:scaleY(1)}}
@keyframes wipe{0%{opacity:0;transform:scaleX(0)}12%{opacity:1;transform:scaleX(1)}90%{opacity:1;transform:scaleX(1)}97%,100%{opacity:0;transform:scaleX(1)}}
@media (prefers-reduced-motion:reduce){.a,.f,.d,.fl,.g,.w,.x{animation:none!important}}
`;
}
const dl = (d) => `style="animation-delay:${f1(d)}s"`;

const fontCache = new Map();
async function embedFont(svgBody) {
  const text = [...new Set((svgBody.match(/>([^<]+)</g) || []).join('').replace(/[<>]/g, ''))]
    .join('')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
  const chars = [...new Set(text + ' ')].sort().join('');
  let css = '';
  for (const w of [400, 700]) {
    const key = w + chars;
    if (!fontCache.has(key)) fontCache.set(key, (await subsetFont(fontFiles[w], chars, { targetFormat: 'woff2' })).toString('base64'));
    css += `@font-face{font-family:'JB';font-weight:${w};src:url(data:font/woff2;base64,${fontCache.get(key)}) format('woff2')}`;
  }
  return css;
}

async function makeSvg({ w, h, th, body, T = 12, extraCss = '', alt = '' }) {
  const css = (await embedFont(body)) + baseCss(T) + extraCss;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(alt)}">
<style>${css}</style>
<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="14" fill="${th.bg}" stroke="${th.border}" stroke-width="2"/>
${body}
</svg>`;
}

const sampleTag = (th, w, h) => `<text x="${w - 24}" y="${h - 18}" font-size="13" fill="${th.text2}" text-anchor="end">Sample data</text>`;

// ---------- sample data ----------
function sampleData() {
  const r = rng(7);
  const days = [];
  const start = new Date(); start.setUTCDate(start.getUTCDate() - 7 * 52 - start.getUTCDay());
  for (let i = 0; i < 53 * 7; i++) {
    const d = new Date(start); d.setUTCDate(start.getUTCDate() + i);
    if (d > new Date()) break;
    const v = r();
    days.push({ date: d.toISOString().slice(0, 10), contributionCount: v < 0.4 ? 0 : Math.floor(v * 12) });
  }
  return {
    commits: 1240, prs: 86, issues: 32, stars: 54, repos: 28, followers: 12,
    total: days.reduce((a, b) => a + b.contributionCount, 0),
    languages: { TypeScript: 40, Vue: 25, JavaScript: 20, Python: 10, HTML: 5 },
    days,
  };
}
const data = real || sampleData();
const isSample = !real;

// ---------- icons ----------
function iconFor(slug) {
  const key = 'si' + slug[0].toUpperCase() + slug.slice(1);
  return simpleIcons[key] || null;
}
function iconSvg(slug, x, y, size, th, mark = '') {
  const ic = iconFor(slug);
  const s = size / 24;
  if (ic) {
    let color = '#' + ic.hex;
    if (lum(color) < 0.3 && th === THEMES.dark) color = th.text;
    if (lum(color) > 0.85 && th === THEMES.light) color = th.text;
    return `<path transform="translate(${x} ${y}) scale(${f1(s)})" d="${ic.path}" fill="${color}"/>`;
  }
  if (mark) return `<text x="${f1(x + size / 2)}" y="${f1(y + size * 0.78)}" font-size="${mark.length > 2 ? 22 : 28}" font-weight="700" fill="${th.lv[3]}" text-anchor="middle">${esc(mark)}</text>`;
  return `<g transform="translate(${x} ${y}) scale(${f1(s)})" fill="none" stroke="${th.text}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></g>`;
}

// ---------- pixel font ----------
const FONT = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#..##', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};
function nameBitmap(name) {
  const letters = [...name.toUpperCase()].map((c) => FONT[c] || FONT[' ']);
  const cols = letters.length * 6 - 1;
  const grid = Array.from({ length: 7 }, () => Array(cols).fill(false));
  letters.forEach((g, li) => g.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') grid[y][li * 6 + x] = true; })));
  return { cols, grid };
}

// ---------- avatar -> 40x40 levels ----------
async function avatarLevels() {
  const file = path.join(root, cfg.avatar);
  const N = 40;
  let img = sharp(file).rotate();
  if (cfg.avatarCrop) img = img.extract(cfg.avatarCrop);
  const big = await img.resize(200, 200, { fit: 'cover' }).blur(2.2).removeAlpha().toBuffer();
  const { data: px } = await sharp(big).resize(N, N, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  // keep colour cues for the background test from an unprocessed copy
  const { data: raw } = await sharp(big).resize(N, N, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const rgb = (i) => [raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]];
  const L = (i) => { const [r, g, b] = [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]]; return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
  // background colour = average of the four corners
  const corners = [0, N - 1, N * (N - 1), N * N - 1].flatMap((c) => [c, c + 1 < N * N ? c + 1 : c]);
  const bgc = [0, 1, 2].map((k) => corners.reduce((a, i) => a + raw[i * 3 + k], 0) / corners.length);
  const dist = (i) => Math.hypot(...rgb(i).map((v, k) => v - bgc[k]));
  const isBg = new Uint8Array(N * N);
  const stack = [];
  for (let i = 0; i < N; i++) stack.push(i, N * (N - 1) + i, i * N, i * N + N - 1);
  while (stack.length) {
    const i = stack.pop();
    const [pr, pg, pb] = rgb(i);
    if (isBg[i] || (dist(i) > 30 && !(pg > pr + 38))) continue;
    isBg[i] = 1;
    const x = i % N, y = (i / N) | 0;
    if (x > 0) stack.push(i - 1);
    if (x < N - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - N);
    if (y < N - 1) stack.push(i + N);
  }
  // drop stray specks: keep only the largest connected subject
  const comp = new Int32Array(N * N).fill(-1); let best = -1, bestSize = 0, cid = 0;
  for (let i0 = 0; i0 < N * N; i0++) {
    if (isBg[i0] || comp[i0] >= 0) continue;
    const st = [i0]; comp[i0] = cid; let size = 0;
    while (st.length) { const i = st.pop(); size++; const x = i % N, y = (i / N) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue; const j = ny * N + nx; if (!isBg[j] && comp[j] < 0) { comp[j] = cid; st.push(j); } } }
    if (size > bestSize) { bestSize = size; best = cid; } cid++;
  }
  for (let i = 0; i < N * N; i++) if (!isBg[i] && comp[i] !== best) isBg[i] = 1;
  const ls = [];
  for (let i = 0; i < N * N; i++) if (!isBg[i]) ls.push(L(i));
  ls.sort((a, b) => a - b);
  const lo = ls[Math.floor(ls.length * 0.02)] ?? 0, hi = ls[Math.floor(ls.length * 0.98)] ?? 1;
  const norm = (i) => Math.min(1, Math.max(0, (L(i) - lo) / Math.max(0.001, hi - lo)));
  const out = { light: [], dark: [] };
  for (let i = 0; i < N * N; i++) {
    if (isBg[i]) { out.light.push(0); out.dark.push(0); continue; }
    const t = norm(i);
    out.light.push(1 + Math.min(5, Math.floor((1 - t) * 6))); // dark features -> strong squares
    out.dark.push(1 + Math.min(5, Math.floor(t * 6))); // bright features -> strong squares
  }
  return { N, levels: out };
}

// ---------- cards ----------
const FULL = 1280, HALF = 630;

async function headerCard(th, name, av) {
  const W = FULL, H = 420, T = 12;
  const lv7 = ['transparent', ...ramp(th.lv.slice(1), 6)];
  // 7 shades: empty + 6 steps
  lv7[0] = th.lv[0];
  let body = '';
  const pitch = 9, size = 7.4, ax = 44, ay = 30;
  const lv = av.levels[name];
  const cx = av.N / 2;
  for (let i = 0; i < av.N * av.N; i++) {
    const x = i % av.N, y = (i / av.N) | 0;
    const dist = Math.hypot(x - cx, y - cx) / (cx * 1.42);
    const d = dist * 1.6 + ((x * 7 + y * 13) % 10) * 0.03;
    body += `<rect class="a" ${dl(d)} x="${ax + x * pitch}" y="${ay + y * pitch}" width="${size}" height="${size}" rx="2" fill="${lv7[lv[i]]}"/>`;
  }
  // name grid
  const { cols, grid } = nameBitmap(cfg.name);
  const gx = 450, avail = W - gx - 44, gp = Math.min(17, Math.floor(avail / cols)), gs = gp - 2.4;
  const rowsTotal = 11, off = 2, gy = 66;
  const r = rng(42);
  let names = '';
  for (let y = 0; y < rowsTotal; y++) {
    for (let x = 0; x < cols; x++) {
      const v = r();
      const lvl = v < 0.55 ? 0 : v < 0.85 ? 1 : 2;
      const px = gx + x * gp, py = gy + y * gp;
      body += `<rect class="a" ${dl(0.2 + x * 0.025)} x="${px}" y="${py}" width="${gs}" height="${gs}" rx="2.5" fill="${th.lv[lvl]}"/>`;
      const ty = y - off;
      if (ty >= 0 && ty < 7 && grid[ty][x]) {
        names += `<rect class="x" style="animation:nameon ${T}s ease-out infinite backwards;animation-delay:${f1(x * 0.045)}s" x="${px}" y="${py}" width="${gs}" height="${gs}" rx="2.5" fill="${th.lv[4]}"/>`;
      }
    }
  }
  const gw = cols * gp, gh = rowsTotal * gp;
  body += names;
  body += `<clipPath id="gc"><rect x="${gx}" y="${gy}" width="${gw}" height="${gh}"/></clipPath>
<linearGradient id="sw" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${th === THEMES.dark ? 0.35 : 0.5}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<g clip-path="url(#gc)"><rect class="x" style="animation:sweep ${T}s ease-in-out infinite" x="${gx}" y="${gy}" width="140" height="${gh}" fill="url(#sw)"/></g>`;
  const ty = gy + gh + 52;
  body += `<text class="f" ${dl(1.6)} x="${gx}" y="${ty}" font-size="24" font-weight="700" fill="${th.text}">${esc(cfg.role)}</text>`;
  body += `<text class="f" ${dl(1.9)} x="${gx}" y="${ty + 36}" font-size="20" fill="${th.text2}">${esc(cfg.location)}</text>`;
  body += `<text class="f" ${dl(2.2)} x="${gx}" y="${ty + 72}" font-size="16" fill="${th.text2}">github.com/${esc(cfg.username)}</text>`;
  const extra = `@keyframes nameon{0%,18%{opacity:0}28%{opacity:1}90%{opacity:1}97%,100%{opacity:0}}@keyframes sweep{0%,30%{transform:translateX(-160px)}60%,100%{transform:translateX(${gw + 20}px)}}`;
  return makeSvg({ w: W, h: H, th, body, T, extraCss: extra, alt: `${cfg.name}, ${cfg.role}` });
}

async function aboutCard(th) {
  const items = cfg.about;
  const rowH = 54, W = FULL, H = 96 + items.length * rowH + 20, T = 12;
  let body = `<text x="40" y="52" font-size="20" font-weight="700" fill="${th.text2}">$ git log --graph --oneline</text>`;
  const lx = 56, y0 = 96;
  body += `<rect class="g" ${dl(0.2)} x="${lx - 1.5}" y="${y0 - 6}" width="3" height="${(items.length - 1) * rowH + 12}" fill="${th.lv[2]}"/>`;
  items.forEach((it, i) => {
    const y = y0 + i * rowH + 6;
    const hash = createHash('sha1').update(it.msg).digest('hex').slice(0, 7);
    const d = 0.5 + i * 0.7;
    let line = `<circle cx="${lx}" cy="${y - 7}" r="7" fill="${i === 0 ? th.lv[3] : th.bg}" stroke="${th.lv[3]}" stroke-width="3"/>`;
    line += `<text x="${lx + 26}" y="${y}" font-size="20" fill="${th.lv[3]}">${hash}</text>`;
    let x = lx + 26 + 7 * 12 + 18;
    if (i === 0) { const tag = '(HEAD -> main)'; line += `<text x="${x}" y="${y}" font-size="20" font-weight="700" fill="${th.lv[3]}">${tag}</text>`; x += (tag.length + 1) * 12; }
    line += `<text x="${x}" y="${y}" font-size="20" fill="${th.text}">${esc(it.msg)}</text>`;
    line += `<text x="${W - 40}" y="${y}" font-size="18" fill="${th.text2}" text-anchor="end">${esc(it.when)}</text>`;
    body += `<g class="f" ${dl(d)}>${line}</g>`;
  });
  return makeSvg({ w: W, h: H, th, body, T, alt: 'git log about me' });
}

async function stackCard(th) {
  const tools = cfg.stack, perRow = 8, gap = 16, pad = 40;
  const tw = (FULL - pad * 2 - gap * (perRow - 1)) / perRow, tH = 124;
  const rows = Math.ceil(tools.length / perRow);
  const H = 84 + rows * (tH + gap) + 12, T = 13;
  let body = `<text x="40" y="52" font-size="20" font-weight="700" fill="${th.text2}">$ cat stack.txt</text>`;
  tools.forEach((t, i) => {
    const x = pad + (i % perRow) * (tw + gap), y = 76 + Math.floor(i / perRow) * (tH + gap);
    const d = 0.2 + i * 0.16;
    let g = `<rect x="${f1(x)}" y="${y}" width="${f1(tw)}" height="${tH}" rx="10" fill="${th.lv[0]}" stroke="${th.border}" stroke-width="1.5"/>`;
    g += iconSvg(t.icon, f1(x + tw / 2 - 20), y + 22, 40, th, t.mark);
    g += `<text x="${f1(x + tw / 2)}" y="${y + 92}" font-size="16" font-weight="700" fill="${th.text}" text-anchor="middle">${esc(t.name)}</text>`;
    body += `<g class="fl" ${dl(d)}>${g}</g>`;
  });
  return makeSvg({ w: FULL, h: H, th, body, T, alt: 'Tech stack' });
}

async function statsCard(th) {
  const W = HALF, H = 380, T = 11;
  const items = [['commits', data.commits], ['PRs', data.prs], ['issues', data.issues], ['stars', data.stars], ['repos', data.repos]];
  const max = Math.max(...items.map((i) => i[1]), 1);
  const maxBlocks = 8, bw = 64, bh = 18, gap = 6, colW = (W - 60) / items.length;
  const baseY = H - 64;
  let body = `<text x="30" y="46" font-size="20" font-weight="700" fill="${th.text2}">$ git shortlog -s</text>`;
  items.forEach(([label, v], i) => {
    const n = v > 0 ? Math.max(1, Math.round((maxBlocks * Math.log(1 + v)) / Math.log(1 + max))) : 0;
    const cx = 30 + colW * i + colW / 2;
    for (let b = 0; b < n; b++) {
      const lvl = Math.min(4, 1 + Math.floor((b / maxBlocks) * 4));
      body += `<rect class="d" ${dl(0.3 + i * 0.35 + b * 0.09)} x="${f1(cx - bw / 2)}" y="${baseY - (b + 1) * (bh + gap) + gap}" width="${bw}" height="${bh}" rx="3" fill="${th.lv[lvl]}"/>`;
    }
    const ty = baseY - n * (bh + gap) + gap - 12;
    body += `<text class="f" ${dl(0.3 + i * 0.35 + n * 0.09)} x="${f1(cx)}" y="${ty}" font-size="20" font-weight="700" fill="${th.text}" text-anchor="middle">${fmt(v)}</text>`;
    body += `<text x="${f1(cx)}" y="${baseY + 28}" font-size="15" fill="${th.text2}" text-anchor="middle">${label}</text>`;
  });
  if (isSample) body += sampleTag(th, W, H);
  return makeSvg({ w: W, h: H, th, body, T, alt: 'GitHub stats' });
}

async function languagesCard(th) {
  const W = HALF, H = 380, T = 12;
  const entries = Object.entries(data.languages).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((a, b) => a + b[1], 0) || 1;
  const top = entries.slice(0, 4).map(([n, v]) => ({ n, pct: (v / total) * 100 }));
  // 100 squares assigned by cumulative share
  const owner = [];
  let acc = 0;
  top.forEach((t, k) => { const to = Math.round(((acc += t.pct) / 100) * 100); while (owner.length < to) owner.push(k); });
  while (owner.length < 100) owner.push(-1);
  const shades = [th.lv[4], th.lv[3], th.lv[2], th.lv[1]];
  let body = `<text x="30" y="46" font-size="20" font-weight="700" fill="${th.text2}">$ git ls-files | wc -c</text>`;
  const ps = 25, ss = 21, gx = 34, gy = 78;
  for (let i = 0; i < 100; i++) {
    const x = i % 10, y = (i / 10) | 0;
    const k = owner[i];
    body += `<rect class="a" ${dl(0.2 + i * 0.03)} x="${gx + x * ps}" y="${gy + y * ps}" width="${ss}" height="${ss}" rx="3" fill="${k < 0 ? th.lv[0] : shades[k]}"/>`;
  }
  top.forEach((t, k) => {
    const y = 100 + k * 44;
    body += `<g class="f" ${dl(1.5 + k * 0.4)}><rect x="330" y="${y - 15}" width="18" height="18" rx="3" fill="${shades[k]}"/>`;
    body += `<text x="360" y="${y}" font-size="18" font-weight="700" fill="${th.text}">${esc(t.n)}</text><text x="${W - 30}" y="${y}" font-size="18" fill="${th.text2}" text-anchor="end">${t.pct.toFixed(1)}%</text></g>`;
  });
  body += `<text x="330" y="${gy + 248}" font-size="14" fill="${th.text2}">1 square = 1% of code</text>`;
  if (isSample) body += sampleTag(th, W, H);
  return makeSvg({ w: W, h: H, th, body, T, alt: 'Top languages' });
}

function streaks(days) {
  let longest = { len: 0, start: -1, end: -1 }, run = 0, rs = 0;
  days.forEach((d, i) => {
    if (d.contributionCount > 0) { if (run === 0) rs = i; run++; if (run > longest.len) longest = { len: run, start: rs, end: i }; } else run = 0;
  });
  let cur = 0, i = days.length - 1;
  if (i >= 0 && days[i].contributionCount === 0) i--; // today may not have a commit yet
  let curEnd = i;
  while (i >= 0 && days[i].contributionCount > 0) { cur++; i--; }
  return { longest, cur, curStart: curEnd - cur + 1, curEnd };
}

async function streakCard(th) {
  const days = data.days;
  const st = streaks(days);
  const cell = 13, gap = 3, pitch = cell + gap, gx = 40, gy = 110, T = 14;
  const weeks = Math.ceil((days.length + (new Date(days[0].date + 'T00:00:00Z').getUTCDay())) / 7);
  const W = FULL, H = 320;
  const counts = days.map((d) => d.contributionCount).filter((c) => c > 0).sort((a, b) => a - b);
  const q = (p) => counts[Math.min(counts.length - 1, Math.floor(counts.length * p))] || 1;
  const cuts = [q(0.25), q(0.5), q(0.75)];
  const level = (c) => (c === 0 ? 0 : c <= cuts[0] ? 1 : c <= cuts[1] ? 2 : c <= cuts[2] ? 3 : 4);
  let body = `<text x="40" y="52" font-size="20" font-weight="700" fill="${th.text2}">$ git log --since="1 year ago" --stat</text>`;
  const off = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  let hl = '';
  days.forEach((d, i) => {
    const idx = i + off, x = gx + Math.floor(idx / 7) * pitch, y = gy + (idx % 7) * pitch;
    body += `<rect class="a" ${dl(0.2 + (x - gx) / 900 * 1.8)} x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" fill="${th.lv[level(d.contributionCount)]}"/>`;
    if (i >= st.longest.start && i <= st.longest.end && st.longest.len > 1) {
      const k = i - st.longest.start, dd = 3 + (k / st.longest.len) * 3.5;
      hl += `<rect class="x" style="animation:streak ${T}s ease-out infinite backwards;animation-delay:${f1(dd)}s" x="${x - 1}" y="${y - 1}" width="${cell + 2}" height="${cell + 2}" rx="3.5" fill="${th.lv[4]}" stroke="${th.text}" stroke-width="1.5"/>`;
    }
  });
  body += hl;
  const sx = gx + weeks * pitch + 56;
  const dfmt = (i) => (i >= 0 && days[i] ? days[i].date : '-');
  const block = (y, big, label, sub) =>
    `<text x="${sx}" y="${y}" font-size="34" font-weight="700" fill="${th.lv[3]}">${big}</text><text x="${sx}" y="${y + 24}" font-size="16" font-weight="700" fill="${th.text}">${label}</text><text x="${sx}" y="${y + 44}" font-size="13" fill="${th.text2}">${sub}</text>`;
  body += `<g class="f" ${dl(1.0)}>${block(92, fmt(data.total), 'contributions', 'last 12 months')}</g>`;
  body += `<g class="f" ${dl(1.4)}>${block(174, st.cur + ' d', 'current streak', st.cur ? dfmt(st.curStart) + ' to ' + dfmt(st.curEnd) : 'no active streak')}</g>`;
  body += `<g class="f" ${dl(1.8)}>${block(256, st.longest.len + ' d', 'longest streak', st.longest.len ? dfmt(st.longest.start) + ' to ' + dfmt(st.longest.end) : '-')}</g>`;
  if (isSample) body += sampleTag(th, W, H);
  const extra = `@keyframes streak{0%{opacity:0}4%{opacity:1}88%{opacity:1}96%,100%{opacity:0}}`;
  return makeSvg({ w: W, h: H, th, body, T, extraCss: extra, alt: 'Contribution streak' });
}

async function projectsHeading(th) {
  const W = FULL, H = 90;
  const body = `<text x="40" y="54" font-size="22" font-weight="700" fill="${th.text}">$ ls ~/projects</text><text x="${W - 40}" y="54" font-size="16" fill="${th.text2}" text-anchor="end">${cfg.projects.length} repos</text>`;
  return makeSvg({ w: W, h: H, th, body, T: 12, alt: 'Projects' });
}

const LANG_LV = { TypeScript: 3, JavaScript: 2, Vue: 3, Svelte: 4, Python: 2, HTML: 2, CSS: 1, PHP: 2, Kotlin: 3, 'C++': 4, 'C#': 4 };
async function projectCard(th, p, i) {
  const W = HALF, H = 190, T = 12;
  let body = `<text x="30" y="56" font-size="24" font-weight="700" fill="${th.lv[3]}">${esc(p.name)}</text>`;
  // wrap description at ~46 chars
  const words = p.desc.split(' '); const lines = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > 46) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  if (cur) lines.push(cur);
  lines.slice(0, 2).forEach((l, k) => { body += `<text x="30" y="${92 + k * 24}" font-size="17" fill="${th.text}">${esc(l)}</text>`; });
  body += `<circle cx="38" cy="${H - 50}" r="7" fill="${th.lv[LANG_LV[p.lang] ?? 3]}"/><text x="54" y="${H - 44}" font-size="15" fill="${th.text2}">${esc(p.lang)}</text>`;
  let tx = 160;
  for (const t of p.tags) {
    const tw = t.length * 9 + 20;
    body += `<rect x="${tx}" y="${H - 66}" width="${tw}" height="28" rx="14" fill="${th.lv[0]}" stroke="${th.border}"/><text x="${tx + tw / 2}" y="${H - 47}" font-size="13" fill="${th.text}" text-anchor="middle">${esc(t)}</text>`;
    tx += tw + 8;
  }
  // corner squares
  for (let k = 0; k < 3; k++) body += `<rect class="a" ${dl(0.3 + k * 0.2 + i * 0.15)} x="${W - 42 + k * 0}" y="${24 + k * 14}" width="10" height="10" rx="2.5" fill="${th.lv[k + 2]}"/>`;
  return makeSvg({ w: W, h: H, th, body, T, alt: `${p.name}: ${p.desc}` });
}

async function linkCard(th, l, i) {
  const W = 300, H = 90, T = 12;
  const label = l.label;
  const iw = 30, gap = 14, tw = label.length * 12.6;
  const sx = (W - (iw + gap + tw)) / 2;
  let body = iconSvg(l.icon, f1(sx), 30, iw, th);
  body += `<text x="${f1(sx + iw + gap)}" y="${H / 2 + 7}" font-size="21" font-weight="700" fill="${th.text}">${esc(label)}</text>`;
  body = `<g class="a" ${dl(0.3 + i * 0.2)}>${body}</g>`;
  return makeSvg({ w: W, h: H, th, body, T, alt: l.label });
}

async function footerCard(th) {
  const W = FULL, H = 170, T = 11;
  let body = `<text class="w" ${dl(0.3)} x="40" y="56" font-size="22" font-weight="700" fill="${th.text}">$ git push origin main</text>`;
  const n = 40, cs = 20, pitch = 29;
  for (let i = 0; i < n; i++) body += `<rect x="${40 + i * pitch}" y="82" width="${cs}" height="${cs}" rx="3" fill="${th.lv[0]}"/>`;
  for (let i = 0; i < n; i++) body += `<rect class="a" ${dl(1 + i * 0.05)} x="${40 + i * pitch}" y="82" width="${cs}" height="${cs}" rx="3" fill="${th.lv[Math.min(4, 1 + Math.floor((i / n) * 4))]}"/>`;
  body += `<text class="f" ${dl(3.3)} x="40" y="142" font-size="20" fill="${th.lv[3]}" font-weight="700">Everything up-to-date</text>`;
  return makeSvg({ w: W, h: H, th, body, T, alt: 'Everything up-to-date' });
}

// ---------- build ----------
const av = { ...(await avatarLevels()) };
const files = {};
async function emit(name, fn) {
  for (const k of ['light', 'dark']) {
    const svg = await fn(THEMES[k], k);
    writeFileSync(path.join(cardsDir, `${name}-${k}.svg`), svg);
  }
  files[name] = true;
}
await emit('header', (th, k) => headerCard(th, k, av));
await emit('about', aboutCard);
await emit('stack', stackCard);
await emit('stats', statsCard);
await emit('languages', languagesCard);
await emit('streak', streakCard);
await emit('projects', projectsHeading);
for (let i = 0; i < cfg.projects.length; i++) await emit(`project-${i}`, (th) => projectCard(th, cfg.projects[i], i));
for (let i = 0; i < cfg.links.length; i++) await emit(`link-${i}`, (th) => linkCard(th, cfg.links[i], i));
await emit('footer', footerCard);

// ---------- README ----------
const ver = (n) => createHash('md5').update(readFileSync(path.join(cardsDir, n + '.svg'))).digest('hex').slice(0, 8);
const pic = (name, alt, width, href) => {
  const img = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg?v=${ver(name + '-dark')}"><img src="profile/cards/${name}-light.svg?v=${ver(name + '-light')}" alt="${esc(alt)}" width="${width}"></picture>`;
  return href ? `<a href="${esc(href)}">${img}</a>` : img;
};
const readme = `<div align="center">

${pic('header', `${cfg.name}, ${cfg.role}`, '100%')}
${pic('about', 'About me, as a git log', '100%')}
${pic('stack', 'Tech stack', '100%')}
${pic('stats', 'GitHub stats', '49%')}
${pic('languages', 'Top languages', '49%')}
${pic('streak', 'Contribution streak', '100%')}
${pic('projects', 'Projects', '100%')}
${cfg.projects.map((p, i) => pic(`project-${i}`, `${p.name}: ${p.desc}`, '49%', p.url)).join('\n')}
${cfg.links.map((l, i) => pic(`link-${i}`, l.label, '23%', l.url)).join('\n')}
${pic('footer', 'Everything up-to-date', '100%')}

</div>
`;
writeFileSync(path.join(root, 'README.md'), readme);
console.log(`Rendered ${Object.keys(files).length} cards x2 themes${isSample ? ' (sample data)' : ''}.`);
