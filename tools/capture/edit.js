#!/usr/bin/env node
// Automatic edit for a captured shot (docs/social-video-plan.md §7).
//
//   node edit.js <name>      reads edits/<name>.json, writes <ads>/video/final/<output> (<ads> = GameDevelopment/ads/vvgame, outside the repo)
//
// An edit names its source recording (<ads>/video/raw/<source>/<source>.rec + .marks.json, made
// by capture.js), the marks to cut from and to, captions placed between marks, and an end
// card. Captions and the end card are drawn by Chrome (so they use the game's own web fonts
// and CSS) as transparent 1080x1920 PNGs and laid over the video by ffmpeg, which also sets
// a constant 30 fps and encodes H.264 + AAC.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
// Ad assets live OUTSIDE this repository (GameDevelopment/ads/vvgame/: the recordings and videos are
// far too large for git). ADS_DIR overrides the place.
const ADS = process.env.ADS_DIR || path.resolve(REPO, '../ads/vvgame');
const name = process.argv[2];
if (!name) { console.log('usage: node edit.js <name>'); process.exit(1); }
const edit = JSON.parse(fs.readFileSync(path.join(HERE, 'edits', `${name}.json`), 'utf8'));
// `wide: true` = a landscape video for YouTube, 1920 x 1080, cut from the takes in video/raw-wide/
// (CAPTURE_WIDE=1 node capture.js ...); otherwise the 1080 x 1920 phone frame.
const WIDE = !!edit.wide;
// `fps` (default 30): 60 keeps every frame of a 60 fps take. A segment's speed should divide the
// take's frames evenly (at 30: 1, 1.5, 2; at 60: 1, 2), or a moving camera judders.
const W = WIDE ? 1920 : 1080, H = WIDE ? 1080 : 1920, FPS = edit.fps || 30;
const RAW = WIDE ? 'video/raw-wide' : 'video/raw';
// Text stays inside the box every platform leaves clear (plan §3): 250 top, 450 bottom. A
// landscape frame has no such strips: text sits just above the bottom edge.
const CAPTION_BOTTOM = WIDE ? 90 : 470;
const SIDES = WIDE ? 'left:260px;right:260px' : 'left:70px;right:140px';

const FONTS = '<link href="https://fonts.googleapis.com/css2?family=Berkshire+Swash&family=Lora:wght@500;700&display=swap" rel="stylesheet">';
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// A caption is one line of text, or a character's words: `who` (their name, small, above) and
// `size` (px, default 84; a long quote wants about 60).
const captionHtml = (c) => `<!doctype html><html><head>${FONTS}<style>
  html,body{margin:0;width:${W}px;height:${H}px;background:transparent}
  .c{position:absolute;${SIDES};bottom:${CAPTION_BOTTOM}px;text-align:center;
     font:400 ${c.size || 84}px/1.12 'Berkshire Swash',serif;color:#fff;
     -webkit-text-stroke:${c.size && c.size < 70 ? 8 : 10}px #1d2b06;paint-order:stroke fill;
     text-shadow:0 6px 14px rgba(0,0,0,.55)}
  .w{display:block;margin-bottom:14px;font:700 44px/1 'Lora',serif;letter-spacing:.06em;text-transform:uppercase;color:#fffbb3;
     -webkit-text-stroke:7px #1d2b06;paint-order:stroke fill}
</style></head><body><div class="c">${c.who ? `<span class="w">${esc(c.who)}</span>` : ''}${esc(c.text)}</div></body></html>`;

// `brand` ({ url }): the logo on its cream panel with the address under it, in the caption's place
// for the whole video (owner 2026-11-15: no captions on the gameplay videos, the name instead).
// In a landscape frame the band is a corner mark, bottom left, out of the middle of the picture
// (`corner: 'right'` = bottom right, for a video whose panels open on the left).
const brandHtml = (b, logo) => (WIDE ? `<!doctype html><html><head>${FONTS}<style>
  html,body{margin:0;width:${W}px;height:${H}px;background:transparent}
  .b{position:absolute;${b.corner === 'right' ? 'right' : 'left'}:56px;bottom:52px;display:flex;flex-direction:column;align-items:center;gap:16px}
  img{width:${b.width || 400}px;padding:18px 26px;border-radius:22px;background:#fffbb3;box-shadow:0 6px 16px rgba(0,0,0,.45)}
  .u{font:700 40px/1 'Lora',serif;color:#fff;letter-spacing:.01em;-webkit-text-stroke:7px #1d2b06;paint-order:stroke fill;text-shadow:0 4px 10px rgba(0,0,0,.55)}
</style></head><body><div class="b"><img src="${logo}">${b.url ? `<div class="u">${esc(b.url)}</div>` : ''}</div></body></html>` : `<!doctype html><html><head>${FONTS}<style>
  html,body{margin:0;width:${W}px;height:${H}px;background:transparent}
  .b{position:absolute;left:70px;right:140px;bottom:${CAPTION_BOTTOM - 80}px;display:flex;flex-direction:column;align-items:center;gap:26px}
  img{width:${b.width || 660}px;padding:28px 40px;border-radius:32px;background:#fffbb3;box-shadow:0 8px 20px rgba(0,0,0,.45)}
  .u{font:700 62px/1 'Lora',serif;color:#fff;letter-spacing:.01em;-webkit-text-stroke:9px #1d2b06;paint-order:stroke fill;text-shadow:0 4px 10px rgba(0,0,0,.55)}
</style></head><body><div class="b"><img src="${logo}">${b.url ? `<div class="u">${esc(b.url)}</div>` : ''}</div></body></html>`);

const endCardHtml = (card, logo) => `<!doctype html><html><head>${FONTS}<style>
  html,body{margin:0;width:${W}px;height:${H}px;background:#77ac0d}
  .w{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${WIDE ? 36 : 56}px;
     background:radial-gradient(ellipse at 50% 42%,#93c626 0%,#77ac0d 55%,#5d8a08 100%)}
  img{width:760px;padding:44px 56px;border-radius:36px;background:#fffbb3;box-shadow:0 14px 30px rgba(0,0,0,.35)} /* the logo is green: it needs the cream panel under it */
  .l{font:400 76px/1.1 'Berkshire Swash',serif;color:#fffbb3;text-shadow:0 4px 8px rgba(0,0,0,.4)}
  .u{font:700 52px/1 'Lora',serif;color:#fff;letter-spacing:.01em;text-shadow:0 3px 6px rgba(0,0,0,.4)}
</style></head><body><div class="w"><img src="${logo}"><div class="l">${esc(card.line)}</div><div class="u">${esc(card.url)}</div></div></body></html>`;

async function renderPngs(jobs) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  for (const j of jobs) {
    await page.setContent(j.html, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: j.file, omitBackground: j.transparent });
  }
  await browser.close();
}

// A segment may name its own `source` take; the edit's `source` is the default.
const takes = {};
// A take is named `<folder>` (file of the same name) or `<folder>/<name>`.
const takePath = (src, ext) => { const [dir, name = dir] = src.split('/'); return path.join(ADS, RAW, dir, `${name}.${ext}`); };
const take = (src) => (takes[src] ||= { rec: takePath(src, 'rec'), marks: JSON.parse(fs.readFileSync(takePath(src, 'marks.json'), 'utf8')).marks, input: Object.keys(takes).length });
// A mark's label, or a number: seconds into the recording itself. (A take that stalled, at a
// teleport say, records less time than passed, so its marks sit late: read the frames and give seconds.)
const at = (label, src = edit.source) => { if (typeof label === 'number') { take(src); return label; } const m = take(src).marks.find((x) => x.label === label); if (!m) throw new Error(`no mark "${label}" in ${src}`); return m.t; };

// The stalls in a take: [t0, t1] pairs where one frame was held for more than 100 ms.
const stalls = (src) => (take(src).stalls ||= (() => {
  const t = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', take(src).rec], { maxBuffer: 1 << 26 }).toString().split('\n').map((x) => parseFloat(x)).filter((x) => !Number.isNaN(x));
  const out = []; for (let i = 0; i + 1 < t.length; i++) if (t[i + 1] - t[i] > 0.1) out.push([t[i], t[i + 1]]);
  return out;
})());

// Segments: pieces of the take, in output order, each optionally sped up. An edit without
// `segments` is one segment from `from` to `to`.
const segs = (edit.segments || [{ from: edit.from, to: edit.to }]).map((g) => {
  const src = g.source || edit.source;
  const a = at(g.from, src) + (g.fromOffset || 0), b = at(g.to, src) + (g.toOffset || 0), speed = g.speed || 1;
  // `smooth: true` on the edit: the moments the game stalled during the take (a panel's first
  // opening, a first trade: one frame held for a tenth of a second or more) are cut out, so the
  // segment is made of the pieces between them. Nothing but the held frame is lost.
  const pieces = [];
  if (edit.smooth) { let from = a; for (const [t0, t1] of stalls(src)) { if (t1 <= a || t0 >= b) continue; if (t0 + 0.017 > from) pieces.push([from, Math.min(b, t0 + 0.017)]); from = Math.max(from, t1); } if (from < b) pieces.push([from, b]); } else pieces.push([a, b]);
  return { ...g, src, input: take(src).input, a, b, speed, pieces, len: pieces.reduce((n, [x, y]) => n + (y - x), 0) / speed };
});
let cursor = 0;
segs.forEach((g) => { g.start = cursor; cursor += g.len; });
const body = cursor;
// A caption sits on one segment (`segment` index, optional `start` / `end` seconds within it;
// `toSegment` carries it across to a later one),
// or between two marks of a single-segment edit (`from` / `to`).
const capTimes = (c) => {
  if (c.segment !== undefined) { const g = segs[c.segment], h = segs[c.toSegment !== undefined ? c.toSegment : c.segment]; return [g.start + (c.start || 0), c.end !== undefined ? g.start + c.end : h.start + h.len - 0.3]; } // ends early: joined segments drift a few frames from the sum
  return [(at(c.from) - segs[0].a) / segs[0].speed, (at(c.to) - segs[0].a) / segs[0].speed];
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'soe-edit-'));
const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(ADS, 'brand/SoELogo.png')).toString('base64');
const caps = (edit.captions || []).map((c, i) => { const [a, b] = capTimes(c); return { ...c, html: captionHtml(c), file: path.join(tmp, `cap${i}.png`), a, b }; });
// `brand.fromSegment`: the band starts with that segment (an opening that fills the frame, the avatar editor, goes without it)
if (edit.brand) { const a = edit.brand.fromSegment ? segs[edit.brand.fromSegment].start : 0; caps.push({ html: brandHtml(edit.brand, logo), file: path.join(tmp, 'brand.png'), a, b: body + 1, always: !a }); }
const card = edit.endCard ? { ...edit.endCard, file: path.join(tmp, 'end.png') } : null;
await renderPngs([
  ...caps.map((c) => ({ html: c.html, file: c.file, transparent: true })),
  ...(card ? [{ html: endCardHtml(card, logo), file: card.file, transparent: false }] : []),
]);

// ffmpeg graph: cut and retime each segment, join them, captions over the result, end card after.
// The recording carries no usable sound (headless). An edit's `music` ({ file (repo-relative),
// start, volume }) is laid under the whole video, end card included, with a fade in and out.
const nTakes = Object.keys(takes).length;
const args = ['-y', '-v', 'error'];
Object.values(takes).forEach((t) => args.push('-i', t.rec));
caps.forEach((c) => args.push('-loop', '1', '-t', body.toFixed(3), '-i', c.file));
if (card) args.push('-loop', '1', '-t', String(card.seconds), '-i', card.file);
const f = [];
Object.values(takes).forEach((t) => { const mine = segs.map((g, i) => (g.input === t.input ? `[s${i}]` : '')).filter(Boolean); f.push(`[${t.input}:v]split=${mine.length}${mine.join('')}`); });
segs.forEach((g, i) => {
  const look = `setpts=PTS/${g.speed},fps=${FPS},scale=${Math.round(W * (g.scale || 1) / 2) * 2}:${Math.round(H * (g.scale || 1) / 2) * 2}:flags=lanczos,crop=${W}:${H}:(iw-${W})/2:${g.anchor === 'top' ? '0' : `(ih-${H})/2`},format=yuv420p,setsar=1[g${i}]`; // `scale` > 1 crops in on the middle (a square board in a tall frame), or with `anchor: 'top'` keeps the top and drops the bottom
  const cut = ([x, y]) => `trim=start=${x.toFixed(3)}:end=${y.toFixed(3)},setpts=PTS-STARTPTS`;
  if (g.pieces.length === 1) { f.push(`[s${i}]${cut(g.pieces[0])},${look}`); return; }
  f.push(`[s${i}]split=${g.pieces.length}${g.pieces.map((_, k) => `[s${i}p${k}]`).join('')}`);
  g.pieces.forEach((p, k) => f.push(`[s${i}p${k}]${cut(p)}[s${i}q${k}]`));
  f.push(`${g.pieces.map((_, k) => `[s${i}q${k}]`).join('')}concat=n=${g.pieces.length}:v=1:a=0,${look}`);
});
f.push(`${segs.map((_, i) => `[g${i}]`).join('')}concat=n=${segs.length}:v=1:a=0[v0]`);
let last = 'v0';
caps.forEach((c, i) => {
  f.push(c.always ? `[${i + nTakes}:v]format=rgba[c${i}]` : `[${i + nTakes}:v]format=rgba,fade=t=in:st=${c.a.toFixed(3)}:d=0.2:alpha=1,fade=t=out:st=${(c.b - 0.2).toFixed(3)}:d=0.2:alpha=1[c${i}]`);
  f.push(`[${last}][c${i}]overlay=0:0${c.always ? '' : `:enable='between(t,${c.a.toFixed(3)},${c.b.toFixed(3)})'`}[v${i + 1}]`);
  last = `v${i + 1}`;
});
let total = body;
if (card) {
  f.push(`[${caps.length + nTakes}:v]fps=${FPS},scale=${W}:${H},format=yuv420p,setsar=1[end]`);
  f.push(`[${last}]setsar=1[bodyv]`, `[bodyv][end]concat=n=2:v=1:a=0[vout]`);
  total += card.seconds;
} else f.push(`[${last}]null[vout]`);

const outFile = path.join(ADS, 'video/final', edit.output);
const music = edit.music ? { start: 0, volume: 0.8, ...edit.music } : null;
if (music) {
  const musicInput = nTakes + caps.length + (card ? 1 : 0);
  args.push('-ss', String(music.start), '-i', path.join(REPO, music.file));
  f.push(`[${musicInput}:a]atrim=duration=${total.toFixed(3)},asetpts=PTS-STARTPTS,volume=${music.volume},afade=t=in:st=0:d=0.4,afade=t=out:st=${(total - 1.2).toFixed(3)}:d=1.2[aout]`);
}
args.push('-filter_complex', f.join(';'), '-map', '[vout]');
if (music) args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '192k'); else args.push('-an');
args.push('-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', '-t', total.toFixed(3), outFile);
execFileSync('ffmpeg', args, { stdio: 'inherit' });
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`wrote ${path.relative(REPO, outFile)} (${(fs.statSync(outFile).size / 1e6).toFixed(1)} MB, ${total.toFixed(1)} s)`);
segs.forEach((g, i) => console.log(`  segment ${i}: ${g.from} -> ${g.to}  x${g.speed}  ${g.start.toFixed(1)}s to ${(g.start + g.len).toFixed(1)}s${g.pieces.length > 1 ? `  (${g.pieces.length - 1} stall${g.pieces.length > 2 ? 's' : ''} cut)` : ''}`));
