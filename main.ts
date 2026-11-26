// THE WORLD IN ONE DAY — Thursday 26 November 2026
// A one-image world newspaper, rendered procedurally to PNG.
// Written from scratch in this session. No network, no clock, no
// randomness: the same input always produces the same bytes.
// Stdlib only: node:fs, node:zlib, node:crypto, node:path.
//
// Pipeline: RGB canvas (1024x1024) -> 5x7 bitmap font (fractional
// scale supported) -> own PNG encoder (raw scanlines, zlib deflate,
// hand-rolled CRC32 table generated in code below).

import * as fs from "node:fs";
import * as zlib from "node:zlib";
import * as crypto from "node:crypto";
import * as path from "node:path";

const W = 1024;
const H = 1024;

// ---------------------------------------------------------------- palette
type RGB = [number, number, number];
const PAPER: RGB = [247, 243, 234];
const INK: RGB = [22, 22, 22];
const RED: RGB = [178, 34, 34];
const NAVY: RGB = [31, 58, 95];
const EUBLUE: RGB = [0, 51, 153];
const GOLD: RGB = [242, 201, 0];
const GREEN: RGB = [46, 125, 50];
const ORANGE: RGB = [196, 112, 0];
const PURPLE: RGB = [106, 63, 160];
const TEAL: RGB = [18, 110, 105];
const GRAY: RGB = [128, 124, 116];
const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [12, 12, 12];
const SAND: RGB = [226, 214, 180];
const SEACOL: RGB = [196, 216, 222];
const BODY: RGB = [60, 58, 52];
const MUTED: RGB = [90, 86, 78];
const HAIR: RGB = [200, 194, 182];

// ---------------------------------------------------------------- canvas
const px = new Uint8Array(W * H * 3);
function fillAll(c: RGB): void {
  for (let i = 0; i < W * H; i++) {
    px[i * 3] = c[0];
    px[i * 3 + 1] = c[1];
    px[i * 3 + 2] = c[2];
  }
}
function setPx(x: number, y: number, c: RGB): void {
  // Round: a fractional x (e.g. fillCircle at a fractional column x)
  // shifts the 3-byte write by up to 2 bytes and rotates the channels
  // (GOLD (242,201,0) rendered as magenta (201,0,242) in the Ebola
  // scene heads — reproduced in isolation). All callers pass integers
  // except fillCircle, so rounding changes nothing else.
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
  const i = (iy * W + ix) * 3;
  px[i] = c[0];
  px[i + 1] = c[1];
  px[i + 2] = c[2];
}
function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W, Math.ceil(x + w));
  const y1 = Math.min(H, Math.ceil(y + h));
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) setPx(xx, yy, c);
  }
}
function hline(x: number, y: number, w: number, c: RGB): void {
  fillRect(x, y, w, 1, c);
}
function vline(x: number, y: number, h: number, c: RGB): void {
  fillRect(x, y, 1, h, c);
}
function rectOutline(x: number, y: number, w: number, h: number, c: RGB, t = 1): void {
  fillRect(x, y, w, t, c);
  fillRect(x, y + h - t, w, t, c);
  fillRect(x, y, t, h, c);
  fillRect(x + w - t, y, t, h, c);
}
// Bresenham line
function line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    setPx(x, y, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}
function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  for (let yy = -r; yy <= r; yy++) {
    const half = Math.floor(Math.sqrt(r * r - yy * yy));
    for (let xx = -half; xx <= half; xx++) setPx(cx + xx, cy + yy, c);
  }
}
function circleOutline(cx: number, cy: number, r: number, c: RGB): void {
  for (let a = 0; a < 360; a += 2) {
    const rad = (a * Math.PI) / 180;
    setPx(Math.round(cx + r * Math.cos(rad)), Math.round(cy + r * Math.sin(rad)), c);
  }
}
// Filled triangle by scanline interpolation
function fillTriangle(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB): void {
  const minY = Math.min(y0, y1, y2);
  const maxY = Math.max(y0, y1, y2);
  for (let y = minY; y <= maxY; y++) {
    const xs: number[] = [];
    const edges: [number, number, number, number][] = [
      [x0, y0, x1, y1],
      [x1, y1, x2, y2],
      [x2, y2, x0, y0],
    ];
    for (const [ax, ay, bx, by] of edges) {
      if ((ay <= y && by > y) || (by <= y && ay > y)) {
        const t = (y - ay) / (by - ay);
        xs.push(ax + t * (bx - ax));
      }
    }
    if (xs.length >= 2) {
      const a = Math.min(...xs);
      const b = Math.max(...xs);
      for (let x = Math.ceil(a); x <= Math.floor(b); x++) setPx(x, y, c);
    }
  }
}
// Small 5-point star (EU circle, decorations)
function star(cx: number, cy: number, r: number, c: RGB): void {
  fillCircle(cx, cy, Math.max(1, Math.round(r * 0.45)), c);
  for (let k = 0; k < 5; k++) {
    const a = (-90 + k * 72) * (Math.PI / 180);
    line(cx, cy, Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a)), c);
  }
}

// ---------------------------------------------------------------- 5x7 font
// Each glyph: 7 rows of 5 bits, written as strings. Defined by hand here.
const FONT: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  a: ["00000", "00000", "01110", "00001", "01111", "10001", "01111"],
  á: ["00010", "00100", "01110", "00001", "01111", "10001", "01111"],
  b: ["10000", "10000", "11110", "10001", "10001", "10001", "11110"],
  c: ["00000", "00000", "01110", "10000", "10000", "10001", "01110"],
  d: ["00001", "00001", "01111", "10001", "10001", "10001", "01111"],
  e: ["00000", "00000", "01110", "10001", "11111", "10000", "01110"],
  f: ["00110", "01001", "01000", "11110", "01000", "01000", "01000"],
  g: ["00000", "01111", "10001", "10001", "01111", "00001", "01110"],
  h: ["10000", "10000", "11110", "10001", "10001", "10001", "10001"],
  i: ["00100", "00000", "01100", "00100", "00100", "00100", "01110"],
  j: ["00010", "00000", "00110", "00010", "00010", "10010", "01100"],
  k: ["10000", "10000", "10010", "10100", "11000", "10100", "10010"],
  l: ["01100", "00100", "00100", "00100", "00100", "00100", "01110"],
  m: ["00000", "00000", "11010", "10101", "10101", "10101", "10101"],
  n: ["00000", "00000", "11110", "10001", "10001", "10001", "10001"],
  o: ["00000", "00000", "01110", "10001", "10001", "10001", "01110"],
  p: ["00000", "00000", "11110", "10001", "10001", "11110", "10000"],
  q: ["00000", "00000", "01111", "10001", "10001", "01111", "00001"],
  r: ["00000", "00000", "10110", "11001", "10000", "10000", "10000"],
  s: ["00000", "00000", "01111", "10000", "01110", "00001", "11110"],
  t: ["01000", "01000", "11100", "01000", "01000", "01000", "00110"],
  u: ["00000", "00000", "10001", "10001", "10001", "10011", "01101"],
  v: ["00000", "00000", "10001", "10001", "10001", "01010", "00100"],
  w: ["00000", "00000", "10001", "10101", "10101", "10101", "01010"],
  x: ["00000", "00000", "10001", "01010", "00100", "01010", "10001"],
  y: ["00000", "10001", "10001", "10001", "01111", "00001", "01110"],
  z: ["00000", "00000", "11111", "00010", "00100", "01000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ",": ["00000", "00000", "00000", "00000", "01100", "00100", "01000"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  ";": ["00000", "01100", "01100", "00000", "01100", "00100", "01000"],
  "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
  "?": ["01110", "10001", "00001", "00010", "00100", "00000", "00100"],
  "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  '"': ["01010", "01010", "00000", "00000", "00000", "00000", "00000"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "-": ["00000", "00000", "00000", "01110", "00000", "00000", "00000"],
  "–": ["00000", "00000", "00000", "01110", "00000", "00000", "00000"],
  "—": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
  "×": ["00000", "10001", "01010", "00100", "01010", "10001", "00000"],
  "€": ["00110", "01001", "10000", "11110", "10000", "01001", "00110"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  "*": ["00000", "00100", "10101", "01110", "10101", "00100", "00000"],
  "#": ["01010", "01010", "11111", "01010", "11111", "01010", "01010"],
  "~": ["00000", "00000", "01001", "10110", "00000", "00000", "00000"],
  "·": ["00000", "00000", "00000", "01100", "01100", "00000", "00000"],
  "_": ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
  "[": ["01110", "01000", "01000", "01000", "01000", "01000", "01110"],
  "]": ["01110", "00010", "00010", "00010", "00010", "00010", "01110"],
};

// Fractional scale: a glyph pixel (col,row) covers
// [round(col*s), round((col+1)*s)) x [round(row*s), round((row+1)*s)).
function glyphW(s: number): number {
  return Math.round(5 * s);
}
function charAdvance(s: number, bold: boolean): number {
  return Math.round(6 * s) + (bold ? Math.max(1, Math.round(s * 0.5)) : 0);
}
function drawGlyph(ch: string, x: number, y: number, s: number, c: RGB, bold: boolean): void {
  const g = FONT[ch] ?? FONT["?"];
  const boldOff = bold ? Math.max(1, Math.round(s * 0.5)) : 0;
  for (let pass = 0; pass <= (bold ? 1 : 0); pass++) {
    const ox = x + pass * boldOff;
    for (let r = 0; r < 7; r++) {
      const py0 = Math.round(y + r * s);
      const py1 = Math.round(y + (r + 1) * s);
      for (let col = 0; col < 5; col++) {
        if (g[r][col] === "1") {
          const px0 = Math.round(ox + col * s);
          const px1 = Math.round(ox + (col + 1) * s);
          fillRect(px0, py0, Math.max(1, px1 - px0), Math.max(1, py1 - py0), c);
        }
      }
    }
  }
}
function textW(t: string, s: number, bold = false): number {
  if (t.length === 0) return 0;
  const adv = charAdvance(s, bold);
  return t.length * adv - (adv - glyphW(s));
}
type Align = "left" | "center" | "right";
function drawText(t: string, x: number, y: number, s: number, c: RGB, bold = false, align: Align = "left"): void {
  let sx = Math.round(x);
  if (align === "center") sx = Math.round(x - textW(t, s, bold) / 2);
  if (align === "right") sx = Math.round(x - textW(t, s, bold));
  for (const ch of t) {
    drawGlyph(ch, sx, y, s, c, bold);
    sx += charAdvance(s, bold);
  }
}
// Greedy word wrap; returns lines that fit maxW pixels.
function wrapText(t: string, maxW: number, s: number, bold = false): string[] {
  const words = t.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const test = cur === "" ? w : cur + " " + w;
    if (textW(test, s, bold) <= maxW || cur === "") {
      cur = test;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur !== "") lines.push(cur);
  return lines;
}
function drawLines(lines: string[], x: number, y: number, s: number, c: RGB, lh: number, bold = false, align: Align = "left"): void {
  lines.forEach((ln, i) => drawText(ln, x, y + i * lh, s, c, bold, align));
}

// ---------------------------------------------------------------- PNG encoder
const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}
function encodePNG(): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0; // filter: none
    raw.set(px.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]);
}

// ---------------------------------------------------------------- layout data
// All facts verified in research.md (Thursday 26 November 2026).
const M = 16; // margin
const CW = W - 2 * M; // 992 content width

const REGIONS: { name: string; n: number; color: RGB }[] = [
  { name: "EUROPE", n: 6, color: NAVY },
  { name: "MIDDLE EAST", n: 2, color: RED },
  { name: "AFRICA", n: 2, color: GREEN },
  { name: "ASIA", n: 2, color: ORANGE },
  { name: "NORTH AMERICA", n: 1, color: PURPLE },
];

const NUMBERS: { big: string; l1: string; l2: string; l2b?: string }[] = [
  { big: "9", l1: "KILLED IN GAZA", l2: "OVERNIGHT" },
  { big: "12,021", l1: "EBOLA CASES", l2: "IN CONGO" },
  { big: "5,904", l1: "EBOLA DEATHS", l2: "IN CONGO" },
  { big: "77,000", l1: "UK NET MIGRATION", l2: "LOWEST SINCE 1997", l2b: "EXCL. PANDEMIC" },
  { big: "€45bn", l1: "EXTRA EU LOAN", l2: "FOR UKRAINE" },
  { big: "2–1", l1: "GB BEAT GERMANY", l2: "DAVIS CUP" },
];

const TIMELINE: { t: string; a: string; b: string }[] = [
  { t: "05:26", a: "NVIDIA", b: "AI SERVERS" },
  { t: "05:29", a: "EBOLA", b: "12,021" },
  { t: "08:00", a: "BANGKOK", b: "BLAST" },
  { t: "08:36", a: "9 KILLED", b: "IN GAZA" },
  { t: "09:00", a: "EU SUMMIT", b: "OPENS" },
  { t: "13:21", a: "MIGRATION", b: "77,000" },
  { t: "13:27", a: "ZELENSKYY", b: "WARNS" },
  { t: "14:45", a: "NEW ECB", b: "CHIEF" },
  { t: "15:14", a: "GB BEAT", b: "GERMANY 2–1" },
  { t: "15:24", a: "DEPARDIEU", b: "TO TRIAL" },
  { t: "16:17", a: "STABBER", b: "GUILTY" },
  { t: "17:13", a: "ELECTION", b: "DELAYED" },
  { t: "18:18", a: "TRUMP POST", b: "461 WORDS" },
  { t: "20:03", a: "PROJECTILE", b: "JAZAN HIT" },
];

type Badge = "CONFIRMED" | "OFFICIAL" | "REPORTED";
const BADGE_COL: Record<Badge, RGB> = { CONFIRMED: GREEN, OFFICIAL: NAVY, REPORTED: RED };

function badge(x: number, y: number, kind: Badge, source: string): void {
  const label = kind + " · " + source;
  const w = textW(label, 1.5, true) + 10;
  fillRect(x, y, w, 15, BADGE_COL[kind]);
  drawText(label, x + 5, y + 2, 1.5, WHITE, true);
}

// ---------------------------------------------------------------- lead scenes
function sceneGaza(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [52, 58, 74]); // dusk sky
  fillRect(x, y + Math.floor(h * 0.62), w, h - Math.floor(h * 0.62), [214, 120, 60]); // horizon glow
  // standing buildings, left and right
  fillRect(x + 8, y + 20, 46, h - 20, [34, 34, 40]);
  fillRect(x + w - 58, y + 14, 50, h - 14, [30, 30, 36]);
  for (let i = 0; i < 4; i++) {
    fillRect(x + 14 + i * 11, y + 28 + (i % 2) * 12, 5, 6, GOLD); // lit windows
    fillRect(x + w - 52 + i * 11, y + 22 + (i % 2) * 14, 5, 6, GOLD);
  }
  // collapsed middle block: jagged rubble (lightened so it reads)
  fillTriangle(x + 70, y + h, x + 130, y + 42, x + 190, y + h, [150, 144, 132]);
  fillTriangle(x + 150, y + h, x + 205, y + 50, x + 250, y + h, [128, 122, 110]);
  fillTriangle(x + 96, y + h, x + 150, y + 58, x + 196, y + h, [168, 162, 148]);
  fillRect(x + 120, y + h - 34, 14, 6, [90, 86, 78]);
  fillRect(x + 178, y + h - 28, 18, 5, [90, 86, 78]);
  // smoke
  fillCircle(x + 128, y + 26, 11, [150, 146, 138]);
  fillCircle(x + 148, y + 16, 8, [168, 164, 156]);
  fillCircle(x + 208, y + 36, 9, [150, 146, 138]);
  // crowd carrying a white-shrouded body on a stretcher
  fillRect(x + 96, y + h - 26, 130, 4, [90, 60, 30]); // stretcher
  fillRect(x + 118, y + h - 36, 84, 10, [240, 240, 235]); // shroud
  for (let i = 0; i < 6; i++) {
    const cxp = x + 84 + i * 26;
    fillCircle(cxp, y + h - 34, 5, [28, 26, 24]); // heads
    fillRect(cxp - 4, y + h - 29, 8, 12, [28, 26, 24]); // bodies
  }
  // caption strip on the scene
  fillRect(x, y + h - 15, w, 15, BLACK);
  drawText("DEIR AL-BALAH, CENTRAL GAZA", x + 6, y + h - 12, 1.5, WHITE, true);
}

function sceneEbola(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [24, 96, 74]); // deep green
  fillRect(x, y + Math.floor(h * 0.7), w, h - Math.floor(h * 0.7), [58, 66, 44]); // ground
  // white tent
  fillTriangle(x + w - 96, y + 14, x + w - 46, y + 14, x + w - 71, y + 48, [238, 236, 228]);
  fillRect(x + w - 78, y + 32, 14, 14, RED);
  fillRect(x + w - 74, y + 36, 6, 6, WHITE);
  // red cross sign
  fillRect(x + 14, y + 12, 26, 26, WHITE);
  fillRect(x + 24, y + 16, 6, 18, RED);
  fillRect(x + 18, y + 22, 18, 6, RED);
  // burial team in yellow PPE, standing behind the coffin
  for (let i = 0; i < 3; i++) {
    const cxp = x + 78 + i * 72;
    fillCircle(cxp, y + h - 62, 7, GOLD); // hooded head
    fillRect(cxp - 5, y + h - 59, 10, 5, WHITE); // white mask
    fillRect(cxp - 9, y + h - 55, 18, 24, GOLD); // suit
    vline(cxp, y + h - 55, 24, [150, 120, 0]); // suit zipper
    fillRect(cxp - 9, y + h - 31, 4, 11, GOLD); // legs
    fillRect(cxp + 5, y + h - 31, 4, 11, GOLD);
    fillRect(cxp - 9, y + h - 22, 4, 4, [40, 36, 30]); // boots
    fillRect(cxp + 5, y + h - 22, 4, 4, [40, 36, 30]);
  }
  // black coffin in front, carried at waist height, gold trim + plaque
  fillRect(x + 70, y + h - 52, 170, 16, [25, 22, 20]);
  fillRect(x + 70, y + h - 52, 170, 2, GOLD);
  fillRect(x + 146, y + h - 49, 14, 10, GOLD);
  // white gloves on the coffin edge, one pair per bearer
  for (let i = 0; i < 3; i++) {
    const cxp = x + 78 + i * 72;
    fillRect(cxp - 11, y + h - 54, 6, 5, WHITE);
    fillRect(cxp + 5, y + h - 54, 6, 5, WHITE);
  }
  fillRect(x, y + h - 15, w, 15, BLACK);
  drawText("BURIAL TEAM, ITURI, CONGO", x + 6, y + h - 12, 1.5, WHITE, true);
}

function sceneEU(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, EUBLUE);
  // Berlaymont-style building
  fillRect(x + 26, y + 22, w - 52, h - 37, [120, 124, 130]);
  fillRect(x + 26, y + 22, w - 52, 5, [90, 94, 100]);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 9; c++) {
      fillRect(x + 38 + c * 28, y + 30 + r * 10, 14, 7, r === 1 && c % 3 === 0 ? GOLD : [40, 52, 66]);
    }
  }
  // circle of 12 gold stars, top right
  const cx0 = x + w - 52;
  const cy0 = y + 16;
  for (let k = 0; k < 12; k++) {
    const a = (-90 + k * 30) * (Math.PI / 180);
    star(Math.round(cx0 + 22 * Math.cos(a)), Math.round(cy0 + 12 * Math.sin(a)), 4, GOLD);
  }
  // gold-lit entrance doorway, centre
  fillRect(x + Math.floor(w / 2) - 13, y + 38, 26, h - 53, [210, 180, 70]);
  rectOutline(x + Math.floor(w / 2) - 13, y + 38, 26, h - 53, [90, 70, 20], 1);
  // row of 27 member-state flags on poles in front of the building
  const FLAGCOLS: RGB[] = [EUBLUE, RED, GOLD, WHITE, GREEN, NAVY];
  for (let i = 0; i < 27; i++) {
    const fx = x + 12 + i * 11;
    vline(fx + 3, y + 44, h - 59, [220, 220, 214]);
    fillRect(fx, y + 44, 7, 5, FLAGCOLS[i % FLAGCOLS.length]);
  }
  // 2-3 leader silhouettes in the doorway, in front of the flags
  for (let i = -1; i <= 1; i++) {
    const cxp = x + Math.floor(w / 2) + i * 10;
    fillCircle(cxp, y + 42, 3, BLACK);
    fillRect(cxp - 3, y + 45, 7, h - 60, BLACK);
  }
  fillRect(x, y + h - 15, w, 15, BLACK);
  drawText("EUROPEAN COUNCIL, BRUSSELS", x + 6, y + h - 12, 1.5, WHITE, true);
}

// ---------------------------------------------------------------- world map
// Coarse continent outlines (lon/lat), drawn equirectangular.
const CONTINENTS: number[][][] = [
  // North America
  [[-168, 66], [-140, 70], [-125, 71], [-110, 68], [-95, 69], [-85, 66], [-80, 62], [-75, 58], [-65, 60], [-55, 52], [-60, 47], [-70, 42], [-75, 35], [-80, 32], [-81, 26], [-84, 30], [-90, 29], [-97, 26], [-97, 16], [-92, 15], [-87, 13], [-83, 9], [-79, 9], [-83, 10], [-90, 14], [-97, 16], [-105, 20], [-110, 23], [-115, 30], [-120, 34], [-125, 40], [-124, 48], [-130, 55], [-150, 60], [-165, 60], [-168, 66]],
  // South America
  [[-79, 9], [-77, 4], [-80, -3], [-81, -6], [-77, -12], [-70, -18], [-70, -23], [-70, -30], [-72, -37], [-73, -44], [-74, -50], [-68, -52], [-65, -55], [-68, -50], [-62, -41], [-58, -34], [-52, -32], [-48, -28], [-41, -23], [-39, -17], [-35, -9], [-35, -6], [-40, -3], [-44, -2], [-50, 0], [-52, 4], [-55, 6], [-60, 8], [-62, 10], [-68, 11], [-72, 12], [-77, 8], [-79, 9]],
  // Eurasia
  [[-10, 36], [-9, 43], [-2, 44], [-4, 48], [0, 50], [4, 53], [8, 57], [10, 59], [5, 60], [10, 64], [18, 69], [28, 71], [35, 68], [45, 68], [55, 68], [65, 69], [75, 72], [90, 75], [105, 77], [120, 73], [135, 72], [150, 70], [160, 69], [170, 66], [178, 65], [170, 60], [162, 58], [158, 52], [156, 51], [150, 59], [142, 59], [140, 53], [135, 43], [130, 42], [127, 40], [122, 39], [120, 34], [115, 30], [110, 20], [108, 18], [105, 10], [103, 7], [100, 7], [98, 10], [97, 16], [94, 17], [92, 21], [89, 22], [86, 20], [80, 15], [77, 8], [75, 12], [72, 20], [66, 25], [62, 25], [58, 25], [56, 27], [54, 27], [52, 28], [50, 30], [48, 30], [44, 29], [40, 28], [36, 36], [33, 36], [30, 36], [27, 37], [23, 36], [22, 37], [19, 40], [18, 40], [15, 38], [16, 39], [12, 42], [10, 44], [8, 44], [3, 43], [0, 39], [-2, 37], [-6, 36], [-9, 37], [-10, 36]],
  // Africa
  [[-6, 35], [-10, 31], [-15, 27], [-17, 21], [-17, 15], [-15, 11], [-13, 8], [-8, 5], [-4, 5], [2, 6], [6, 4], [9, 4], [9, 0], [12, -4], [13, -10], [12, -17], [14, -22], [16, -28], [19, -34], [25, -34], [28, -32], [32, -28], [35, -24], [40, -16], [40, -10], [42, -4], [46, -1], [51, 2], [51, 10], [48, 11], [43, 11], [40, 15], [39, 20], [37, 22], [35, 28], [33, 31], [30, 31], [25, 32], [20, 32], [15, 32], [11, 34], [10, 37], [5, 37], [-6, 35]],
  // Australia
  [[114, -22], [114, -30], [115, -33], [118, -35], [124, -33], [129, -32], [132, -32], [135, -35], [138, -35], [140, -38], [145, -38], [147, -39], [150, -37], [153, -32], [153, -27], [150, -23], [146, -19], [142, -15], [142, -11], [137, -12], [135, -15], [132, -12], [130, -13], [126, -14], [122, -17], [118, -20], [114, -22]],
  // Greenland
  [[-45, 60], [-40, 64], [-32, 68], [-22, 70], [-20, 74], [-25, 78], [-35, 80], [-50, 80], [-58, 76], [-58, 70], [-53, 66], [-50, 62], [-45, 60]],
];

function drawMap(x0: number, y0: number, w: number, h: number): void {
  fillRect(x0, y0, w, h, SEACOL);
  const lon0 = -170;
  const lon1 = 190;
  const lat0 = -58;
  const lat1 = 84;
  const pxPerLon = w / (lon1 - lon0);
  const pxPerLat = h / (lat1 - lat0);
  const X = (lon: number) => x0 + (lon - lon0) * pxPerLon;
  const Y = (lat: number) => y0 + (lat1 - lat) * pxPerLat;
  for (const poly of CONTINENTS) {
    const pts = poly.map(([lo, la]) => [X(lo), Y(la)] as [number, number]);
    const minY = Math.floor(Math.min(...pts.map((p) => p[1])));
    const maxY = Math.ceil(Math.max(...pts.map((p) => p[1])));
    for (let yy = minY; yy <= maxY; yy++) {
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % pts.length];
        if ((ay <= yy && by > yy) || (by <= yy && ay > yy)) {
          xs.push(ax + ((yy - ay) / (by - ay)) * (bx - ax));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let xx = Math.ceil(xs[k]); xx <= Math.floor(xs[k + 1]); xx++) setPx(xx, yy, SAND);
      }
    }
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % pts.length];
      line(Math.round(ax), Math.round(ay), Math.round(bx), Math.round(by), [150, 138, 108]);
    }
  }
  // pins: [number, lon, lat, dx, dy] — dx/dy spread the Europe cluster.
  // Badge offsets are recomputed from the equirectangular projection
  // (map 770x96: 2.139 px/deg lon, 0.676 px/deg lat); every badge pair
  // is >= 21 px centre-to-centre, so r=9 badges never touch.
  const PINS: [number, number, number, number, number][] = [
    [1, 35.5, 31.5, 0, 0], // Gaza
    [2, 23.0, -3.0, 0, 0], // Congo
    [3, 4.35, 50.85, 11, -10], // Brussels
    [4, 100.5, 13.75, 0, 0], // Bangkok
    [5, 30.5, 50.45, 17, -9], // Kyiv
    [6, 42.55, 16.9, 8, 10], // Jazan
    [7, -0.1, 51.5, -27, -8], // London
    [8, -15.6, 11.9, -20, 7], // Guinea-Bissau
    [9, 103.8, 1.35, 18, 2], // SE Asia
    [10, 11.34, 44.5, 4, 25], // Bologna
    [11, -77.0, 38.9, 0, 0], // Washington DC
    [12, 2.35, 48.85, -25, 14], // Paris
    [13, -0.18, 52.33, -51, 11], // Huntingdon, Cambs (train trial)
  ];
  for (const [n, lo, la, dx, dy] of PINS) {
    const tx = Math.round(X(lo));
    const ty = Math.round(Y(la));
    const cx = tx + dx;
    const cy = ty + dy;
    if (dx !== 0 || dy !== 0) line(tx, ty, cx, cy, INK);
    fillCircle(tx, ty, 2, INK);
    fillCircle(cx, cy, 9, RED);
    circleOutline(cx, cy, 9, WHITE);
    drawText(String(n), cx, cy - 5, 1.5, WHITE, true, "center");
  }
  // legend band across the bottom of the map
  fillRect(x0, y0 + h - 15, w, 15, WHITE);
  hline(x0, y0 + h - 15, w, INK);
  drawText("CONFIRMED 2+ OUTLETS · OFFICIAL ON RECORD · REPORTED ONE OUTLET", x0 + w / 2, y0 + h - 12, 1.5, INK, true, "center");
}

// ---------------------------------------------------------------- story blocks
// Returns the y just below the block.
function leadColumn(x: number, y: number, w: number, num: number, kicker: string, kickerCol: RGB, headline: string, body: string, badgeKind: Badge, source: string, scene: (x: number, y: number, w: number, h: number) => void, headScale = 3): number {
  const sceneH = 70;
  scene(x, y, w, sceneH);
  let cy = y + sceneH + 4;
  fillRect(x, cy, 20, 15, kickerCol);
  drawText(String(num), x + 10, cy + 2, 1.5, WHITE, true, "center");
  drawText(kicker, x + 26, cy + 2, 1.5, kickerCol, true);
  cy += 19;
  const hl = wrapText(headline, w, headScale, true);
  drawLines(hl, x, cy, headScale, INK, 21, true);
  cy += hl.length * 21 + 3;
  const bl = wrapText(body, w, 2, false);
  drawLines(bl, x, cy, 2, BODY, 15, false);
  cy += bl.length * 15 + 4;
  badge(x, cy, badgeKind, source);
  return cy + 15;
}

function smallStory(x: number, y: number, w: number, num: number, kicker: string, kickerCol: RGB, headline: string, body: string, badgeKind: Badge, source: string, headH: number): number {
  fillRect(x, y, w, headH, kickerCol);
  drawText(String(num), x + 6, y + Math.floor(headH / 2) - 5, 1.5, WHITE, true);
  drawText(kicker, x + 24, y + Math.floor(headH / 2) - 5, 1.5, WHITE, true);
  let cy = y + headH + 5;
  const hl = wrapText(headline, w, 2, true);
  drawLines(hl, x, cy, 2, INK, 16, true);
  cy += hl.length * 16 + 3;
  const bl = wrapText(body, w, 1.5, false);
  drawLines(bl, x, cy, 1.5, BODY, 12, false);
  cy += bl.length * 12 + 4;
  badge(x, cy, badgeKind, source);
  return cy + 15;
}

// ---------------------------------------------------------------- build page
function build(): void {
  fillAll(PAPER);
  fillRect(0, 0, W, 6, RED);
  let y = 10;

  // Top line
  drawText("ONE DAY OF WORLD NEWS — ONE PICTURE", M, y, 2, RED, true);
  drawText("13 STORIES · 5 REGIONS · 8 FIELDS", W - M, y, 2, INK, true, "right");
  y += 15;

  // Masthead
  drawText("THE WORLD IN ONE DAY", W / 2, y, 3, INK, true, "center");
  y += 22;
  drawText("THURSDAY 26 NOVEMBER 2026", W / 2, y, 6, INK, true, "center");
  y += 43;
  drawText("GAZA STRIKES · EBOLA PASSES 12,000 · EU SUMMIT IN BRUSSELS", W / 2, y, 2, MUTED, true, "center");
  y += 15;
  fillRect(M, y, CW, 2, INK);
  y += 4;

  // Region strip
  const segW = CW / REGIONS.length;
  REGIONS.forEach((r, i) => {
    const sx = M + i * segW;
    fillRect(Math.round(sx), y, Math.ceil(segW) - 1, 20, r.color);
    drawText(r.name + "  " + r.n, Math.round(sx + segW / 2), y + 5, 1.5, WHITE, true, "center");
  });
  y += 22;

  // Numbers strip
  const cellW = CW / NUMBERS.length;
  NUMBERS.forEach((n, i) => {
    const cx = M + i * cellW + cellW / 2;
    if (i > 0) vline(Math.round(M + i * cellW), y + 4, 48, HAIR);
    drawText(n.big, cx, y, 4, RED, true, "center");
    if (n.l2b) {
      // Two-line sublabel (D3): keep the pandemic qualifier visible.
      drawText(n.l1, cx, y + 29, 1.5, INK, true, "center");
      drawText(n.l2, cx, y + 41, 1.5, MUTED, false, "center");
      drawText(n.l2b, cx, y + 53, 1.5, MUTED, false, "center");
    } else {
      drawText(n.l1, cx, y + 29, 1.5, INK, true, "center");
      drawText(n.l2, cx, y + 41, 1.5, MUTED, false, "center");
    }
  });
  y += 65;
  hline(M, y, CW, HAIR);
  y += 5;

  // Timeline
  drawText("THE DAY IN UTC", M, y, 2, RED, true);
  drawText("ALL TIMES UTC — THURSDAY 26 NOVEMBER 2026", W - M, y, 2, INK, true, "right");
  y += 15;
  const tCellW = CW / 7;
  TIMELINE.forEach((ev, i) => {
    const row = Math.floor(i / 7);
    const col = i % 7;
    const cx = M + col * tCellW + tCellW / 2;
    const cy = y + row * 48;
    // Separators span time + first label only: the wider second label
    // (scale 2.5) crosses the cell boundary, so no line may run through it.
    if (col > 0) vline(Math.round(M + col * tCellW), cy, 27, [210, 204, 192]);
    drawText(ev.t, cx, cy, 2, RED, true, "center");
    drawText(ev.a, cx, cy + 14, 2, INK, true, "center");
    // Scale 2.4, not 2.5: at 2.5 the "GERMANY 2–1" and "TO TRIAL"
    // labels nearly touch (4 px gap, measured); at 2.4 the gap is 12 px.
    drawText(ev.b, cx, cy + 28, 2.4, INK, false, "center");
  });
  y += 96;
  fillRect(M, y, CW, 2, INK);
  y += 4;

  // Leads
  const gap = 12;
  const colW = (CW - 2 * gap) / 3;
  const leadEnd1 = leadColumn(M, y, colW, 1, "GAZA · MIDDLE EAST · CONFLICT", RED, "NINE KILLED IN GAZA STRIKES", "Nine killed overnight, including Hamas deputy education minister Khaled Abu Nada.", "CONFIRMED", "REUTERS", sceneGaza);
  const leadEnd2 = leadColumn(M + colW + gap, y, colW, 2, "CONGO · AFRICA · HEALTH", GREEN, "EBOLA PASSES 12,000 CASES", "Ebola cases pass 12,000; 5,904 dead in the second-largest outbreak ever.", "CONFIRMED", "REUTERS, AP", sceneEbola);
  const leadEnd3 = leadColumn(M + 2 * (colW + gap), y, colW, 3, "BRUSSELS · EUROPE · POLITICS", NAVY, "EU LEADERS SPLIT OVER €45BN UKRAINE LOAN", "Leaders debate €45bn Ukraine loan proposal; Hernández de Cos chosen as next ECB chief.", "CONFIRMED", "REUTERS", sceneEU, 2.4);
  y = Math.max(leadEnd1, leadEnd2, leadEnd3) + 4;
  fillRect(M, y, CW, 2, INK);
  y += 5;

  // Secondary stories S1–S4
  const sColW = (CW - 3 * gap) / 4;
  const sEnd1 = smallStory(M, y, sColW, 4, "BANGKOK · ASIA", ORANGE, "Bangkok refinery blast injures nine", "Three critical after blast at Bangchak plant; output halted.", "CONFIRMED", "CNN, AP", 19);
  const sEnd2 = smallStory(M + sColW + gap, y, sColW, 5, "KYIV · EUROPE", RED, "Russia hits Kyiv overnight", "113 drones hit 20 sites; Zelenskyy warns of a new grid attack.", "CONFIRMED", "AP, REUTERS", 19);
  const sEnd3 = smallStory(M + 2 * (sColW + gap), y, sColW, 6, "JAZAN · MIDDLE EAST", RED, "Projectile hits Jazan refinery; one worker killed", "Saudi ministry confirms strike and fire; attacker not identified.", "OFFICIAL", "KSA MINISTRY", 19);
  const sEnd4 = smallStory(M + 3 * (sColW + gap), y, sColW, 7, "LONDON · EUROPE", NAVY, "UK net migration falls to 77,000", "Lowest since 1997 outside Covid, down from 204,000, ONS data show.", "OFFICIAL", "ONS", 19);
  y = Math.max(sEnd1, sEnd2, sEnd3, sEnd4) + 3;

  // Also today: A1–A3
  drawText("ALSO TODAY — THREE MORE STORIES", M, y, 2, RED, true);
  y += 15;
  const aColW = (CW - 2 * gap) / 3;
  const aEnd1 = smallStory(M, y, aColW, 8, "GUINEA-BISSAU · AFRICA", GREEN, "Guinea-Bissau delays elections to November 2028", "Military rulers extend transition two years after last year's coup.", "CONFIRMED", "REUTERS, AP", 17);
  const aEnd2 = smallStory(M + aColW + gap, y, aColW, 9, "SE ASIA · TECHNOLOGY", PURPLE, "Nvidia halts AI server shipments to four states", "Malaysia, Singapore, Thailand, Indonesia hit by US export rules.", "REPORTED", "REUTERS / FT", 17);
  const aEnd3 = smallStory(M + 2 * (aColW + gap), y, aColW, 10, "BOLOGNA · SPORT", TEAL, "Great Britain beat Germany 2–1 in Davis Cup", "Patten and Skupski win deciding doubles in Bologna.", "CONFIRMED", "LTA", 17);
  y = Math.max(aEnd1, aEnd2, aEnd3) + 3;

  // Ticker: T1–T3, one line each
  drawText("THE TICKER — IN BRIEF", M, y, 2, RED, true);
  y += 15;
  const TICKER: { n: number; text: string; kind: Badge; src: string }[] = [
    { n: 11, text: "Trump uses Thanksgiving post to attack foes and immigrants", kind: "REPORTED", src: "REUTERS" },
    { n: 12, text: "Depardieu ordered to stand trial over 2018 rape case", kind: "CONFIRMED", src: "REUTERS, AP" },
    { n: 13, text: "Train stabber guilty of 14 attempted murder counts", kind: "CONFIRMED", src: "REUTERS, BBC" },
  ];
  for (const t of TICKER) {
    drawText(String(t.n), M, y, 1.5, RED, true);
    drawText(t.text, M + 24, y, 1.5, INK, true);
    drawText("— " + t.kind + " · " + t.src, M + 24 + textW(t.text, 1.5, true) + 12, y, 1.5, MUTED, false);
    y += 12;
  }
  y += 1;

  // Map + fields
  drawText("WHERE IT HAPPENED", M, y, 2, RED, true);
  drawText("THE DAY BY FIELD", 796, y, 2, RED, true);
  y += 15;
  const mapY = y;
  const mapH = 96;
  drawMap(M, mapY, 770, mapH);
  rectOutline(M, mapY, 770, mapH, INK, 1);
  const FIELDS: [string, number, RGB][] = [
    ["CONFLICT", 3, RED],
    ["POLITICS", 4, NAVY],
    ["HEALTH", 1, GREEN],
    ["DISASTER", 1, ORANGE],
    ["TECHNOLOGY", 1, PURPLE],
    ["SPORT", 1, TEAL],
    ["CULTURE & LAW", 1, [120, 90, 40]],
    ["LAW", 1, GRAY],
  ];
  // Single column: the wider map (770, +25.6% area) leaves 212 px for
  // the field list; 8 rows at pitch 12 fit exactly in the 96 px map band.
  FIELDS.forEach((f, i) => {
    const fx = 796;
    const fy = mapY + 1 + i * 12;
    fillRect(fx, fy + 1, 9, 9, f[2]);
    drawText(f[0] + "  " + f[1], fx + 14, fy, 1.5, INK, true);
  });
  y = mapY + mapH;
  // Map caption, one line under the map (moved from the fields column).
  drawText("Map numbers match the story numbers above.", M, y + 1, 1.5, MUTED, false);
  y += 14;

  // Footer
  fillRect(M, y, CW, 1, INK);
  y += 3;
  fillRect(M, y, CW, 30, [250, 235, 220]);
  rectOutline(M, y, CW, 30, RED, 1);
  drawText("DATE CHECK — Every story here happened on Thursday 26 November 2026.", M + 8, y + 3, 2, INK, true);
  drawText("Sources: Reuters · AP · CNN · LTA · ONS · Saudi Energy Ministry · Financial Times — Original drawings.", M + 8, y + 17, 1.5, MUTED, false);
  y += 30;
  // y should now be <= 1024; leave the bottom margin as paper.
}

// ---------------------------------------------------------------- main
function main(): void {
  build();
  const png = encodePNG();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "./out";
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "entry.png");
  fs.writeFileSync(outPath, png);
  const sha = crypto.createHash("sha256").update(png).digest("hex");
  console.log(`wrote ${outPath}`);
  console.log(`size=${png.length} bytes sha256=${sha}`);
  console.log(`dimensions=${W}x${H}`);
}

main();
