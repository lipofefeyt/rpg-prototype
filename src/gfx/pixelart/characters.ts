import { PixelCanvas, ramp, type Ramp } from "@/gfx/pixelDraw";

/**
 * World characters (player + NPCs): 24x32 logical px frames drawn at full device resolution
 * (k = SCREEN_K canvas pixels per design unit), so one canvas pixel is one device pixel.
 * 12 frames per sheet, row-major: rows = down, up, left, right; columns = idle, step A, step B.
 * `right` is the `left` frame mirrored. Feet stand on design y = 30; the sprite's anchor
 * (origin y = ANCHOR_Y) puts them on the bottom edge of the tile.
 */

export const CHAR_W = 24;
export const CHAR_H = 32;
/** Origin y that places the feet at the bottom of the tile when the sprite sits at the tile centre. */
export const CHAR_ANCHOR_Y = 22 / 32;

export type Dir = 0 | 1 | 2; // down, up, left (right = left flipped)

export interface Look {
  skin: Ramp;
  top: Ramp;
  pants: Ramp;
  shoes: Ramp;
  /** A long robe replaces the legs. */
  robe?: Ramp;
  /** Drawn behind the body (cape, backpack, spear shaft). */
  behind?: (c: PixelCanvas, d: Dir, f: number) => void;
  /** Hair / hat, drawn over the head. */
  hair: (c: PixelCanvas, d: Dir) => void;
  /** Drawn over the body (apron, belt, held tool). */
  front?: (c: PixelCanvas, d: Dir, f: number) => void;
}

const EYE = ramp(0x000000, 0x1a1218, 0x4a3a44, 3);

function legsFrontBack(c: PixelCanvas, look: Look, f: number, bob: number): void {
  for (const side of ["L", "R"] as const) {
    const lift = (f === 1 && side === "L") || (f === 2 && side === "R") ? 1.8 : 0;
    const x = side === "L" ? 9.8 : 14.2;
    const endY = 29 - lift;
    c.capsule(x, 23 + bob, 2.5, x, endY, 2.3, look.pants, { texture: 0.15, seed: 1 });
    c.ellipse(x + (side === "L" ? -0.2 : 0.2), endY + 0.9, 3.1, 1.8, look.shoes);
  }
}

function robeFrontBack(c: PixelCanvas, look: Look, f: number, bob: number): void {
  const r = look.robe!;
  const sway = f === 0 ? 0 : f === 1 ? 0.7 : -0.7;
  c.ellipse(9.6, 30.2, 2.6, 1.4, look.shoes); c.ellipse(14.4, 30.2, 2.6, 1.4, look.shoes);
  c.poly([[6.8, 17 + bob], [17.2, 17 + bob], [20 + sway, 30], [4 + sway, 30]], r, { texture: 0.2, seed: 2, puff: 0.5 });
}

function torsoArmsFrontBack(c: PixelCanvas, look: Look, f: number, bob: number): void {
  const sw = f === 1 ? 1.2 : f === 2 ? -1.2 : 0;
  c.ellipse(12, 19.2 + bob, 5.9, 5.5, look.top, { texture: 0.2, seed: 3 });
  c.capsule(6.2, 16.6 + bob, 2.1, 5.6, 22.2 + bob + sw, 1.9, look.top, { texture: 0.2, seed: 4 });
  c.capsule(17.8, 16.6 + bob, 2.1, 18.4, 22.2 + bob - sw, 1.9, look.top, { texture: 0.2, seed: 5 });
  c.ellipse(5.5, 23.6 + bob + sw, 1.7, 1.6, look.skin);
  c.ellipse(18.5, 23.6 + bob - sw, 1.7, 1.6, look.skin);
}

function headFrontBack(c: PixelCanvas, look: Look, d: Dir, bob: number): void {
  c.ellipse(12, 9.6 + bob, 6.6, 6.4, look.skin, { texture: 0.08, seed: 6 });
  if (d === 0) {
    c.ellipse(9.5, 10.6 + bob, 1, 1.3, EYE, { edge: false, flat: 0.6 });
    c.ellipse(14.5, 10.6 + bob, 1, 1.3, EYE, { edge: false, flat: 0.6 });
    c.px(9.2, 10 + bob, 0xffffff); c.px(14.2, 10 + bob, 0xffffff);
    c.rect(11, 13.1 + bob, 2, 0.55, 0x7a3a30);
  }
}

function bodySide(c: PixelCanvas, look: Look, f: number, bob: number): void {
  const stride = f === 1 ? 2.1 : f === 2 ? -2.1 : 0;
  // far leg, then near leg
  const leg = (x: number, shade: number) => {
    if (look.robe) return;
    c.capsule(x, 23 + bob, 2.4, x + (stride === 0 ? 0 : 0), 29, 2.2, look.pants, { texture: 0.15, seed: 7, bias: shade });
    c.ellipse(x - 0.9, 30, 3.2, 1.8, look.shoes);
  };
  if (look.robe) {
    const sway = f === 0 ? 0 : f === 1 ? 0.8 : -0.8;
    c.ellipse(11, 30.4, 3, 1.4, look.shoes);
    c.poly([[7.6, 17 + bob], [16.4, 17 + bob], [18.6 + sway, 30], [5.6 + sway, 30]], look.robe, { texture: 0.2, seed: 8, puff: 0.5 });
  } else {
    leg(12 + stride, -1);
    leg(12 - stride, 0);
  }
  c.ellipse(12, 19.2 + bob, 4.6, 5.5, look.top, { texture: 0.2, seed: 9 });
  const sw = f === 1 ? -2 : f === 2 ? 2 : 0;
  c.capsule(12, 16.6 + bob, 2.1, 12 + sw, 22.2 + bob, 1.9, look.top, { texture: 0.2, seed: 10 });
  c.ellipse(12 + sw, 23.6 + bob, 1.7, 1.6, look.skin);
  // head in profile (faces left)
  c.ellipse(11.6, 9.6 + bob, 6.3, 6.4, look.skin, { texture: 0.08, seed: 11 });
  c.ellipse(8.4, 10.5 + bob, 0.95, 1.25, EYE, { edge: false, flat: 0.6 });
  c.px(8.1, 10 + bob, 0xffffff);
  c.ellipse(5.6, 11.6 + bob, 1.1, 1, look.skin, { bias: 0.5, edge: false });
  c.rect(7, 13.2 + bob, 1.6, 0.5, 0x7a3a30);
  c.ellipse(13.6, 11 + bob, 1.2, 1.5, look.skin, { bias: -0.7 });
}

/** Renders one frame (dir 0..2, frame 0..2) of a look into `c`. */
export function drawCharacterFrame(c: PixelCanvas, look: Look, d: Dir, f: number): void {
  const bob = f === 0 ? 0 : -0.45;
  look.behind?.(c, d, f);
  if (d === 2) {
    bodySide(c, look, f, bob);
  } else {
    if (look.robe) robeFrontBack(c, look, f, bob); else legsFrontBack(c, look, f, bob);
    torsoArmsFrontBack(c, look, f, bob);
    headFrontBack(c, look, d, bob);
  }
  look.hair(c, d);
  look.front?.(c, d, f);
  c.outline();
}

/** All 12 frames of a sheet, in frame-index order (down, up, left, right x idle, A, B). */
export function renderCharacter(look: Look, k: number): PixelCanvas[] {
  const frames: PixelCanvas[] = [];
  for (const row of [0, 1, 2, 3] as const) {
    for (let f = 0; f < 3; f++) {
      const c = new PixelCanvas(Math.round(CHAR_W * k), Math.round(CHAR_H * k), k);
      drawCharacterFrame(c, look, (row === 3 ? 2 : row) as Dir, f);
      if (row === 3) c.flipX();
      frames.push(c);
    }
  }
  return frames;
}

// ── Looks ─────────────────────────────────────────────────────────────────────

const SKIN = ramp(0x7a4a30, 0xe8b88c, 0xffe2c4, 4);
const SKIN_DARK = ramp(0x5a3220, 0xb07a52, 0xe0aa80, 4);
const BROWN = ramp(0x2c1a10, 0x6a4020, 0xb07a40, 4);
const GOLD = ramp(0x8a5a10, 0xe0b030, 0xfff0a0, 3);
const STEEL = ramp(0x2c3444, 0x7a8698, 0xe6edf8, 4);

/** The player: a red-capped trainer in a blue jacket with a small yellow pack. */
const CAP = ramp(0x601010, 0xc82828, 0xff7a6a, 4);
const HAIR_DARK = ramp(0x0a0608, 0x2a1c18, 0x5a4034, 3);
const BILL = ramp(0x4a0c0c, 0x962020, 0xd45a4a, 3);
export const PLAYER: Look = {
  skin: SKIN,
  top: ramp(0x14306a, 0x2a5cc8, 0x7aa8f4),
  pants: ramp(0x0c1438, 0x1c2c70, 0x4a5ca8, 4),
  shoes: ramp(0x30343c, 0x7a808c, 0xc8ccd4, 3),
  hair: (c, d) => {
    if (d === 0) {
      c.ellipse(6.6, 10.6, 1.7, 2.8, HAIR_DARK); c.ellipse(17.4, 10.6, 1.7, 2.8, HAIR_DARK);
      c.ellipse(12, 5.8, 7, 4.4, CAP);
      c.ellipse(12, 7.8, 6, 1.3, BILL, { edge: false });
    } else if (d === 1) {
      c.ellipse(12, 7.2, 7, 5.6, CAP);
      c.ellipse(12, 12, 5.2, 1.8, HAIR_DARK);
    } else {
      c.ellipse(13.2, 6.8, 6.6, 4.4, CAP);
      c.poly([[9.6, 7.2], [3.4, 8.6], [9.6, 9.4]], BILL, { puff: 0.9 });
      c.ellipse(15.6, 11.4, 2.2, 2.6, HAIR_DARK);
    }
  },
  front: (c, d) => {
    if (d === 0) c.rect(9.2, 14.6, 5.6, 1.1, 0xe8e8f0);
    if (d === 1) c.ellipse(12, 19.2, 4.6, 4.6, ramp(0x8a6a10, 0xe0b830, 0xfff0a0, 4), { texture: 0.15, seed: 20 });
    if (d === 2) c.ellipse(15.2, 19.2, 2.6, 4.4, ramp(0x8a6a10, 0xe0b830, 0xfff0a0, 4), { texture: 0.15, seed: 21 });
  },
};

/** Elder: silver-haired sage in a lavender robe with a long beard and a staff. */
const WHITE = ramp(0x8a8a9a, 0xd8d8e4, 0xffffff, 4);
export const ELDER: Look = {
  skin: SKIN,
  top: ramp(0x3a2a6a, 0x7a5ab8, 0xc0a8f0),
  pants: ramp(0x3a2a6a, 0x7a5ab8, 0xc0a8f0, 4),
  shoes: BROWN,
  robe: ramp(0x3a2a6a, 0x7a5ab8, 0xc0a8f0),
  behind: (c, d) => { if (d === 1) c.ellipse(12, 15, 7.4, 8.4, WHITE, { texture: 0.4, seed: 30 }); },
  hair: (c, d) => {
    if (d === 0) {
      c.ellipse(12, 6.4, 7.2, 4.6, WHITE, { texture: 0.3, seed: 31 });
      c.ellipse(6.2, 11.4, 1.8, 4, WHITE); c.ellipse(17.8, 11.4, 1.8, 4, WHITE);
      c.poly([[8.2, 12.4], [15.8, 12.4], [14, 21], [12, 22.6], [10, 21]], WHITE, { texture: 0.3, seed: 32, puff: 0.5 });
    } else if (d === 1) {
      c.ellipse(12, 9.4, 7.2, 6.6, WHITE, { texture: 0.3, seed: 33 });
    } else {
      c.ellipse(13.6, 8.8, 6.6, 6, WHITE, { texture: 0.3, seed: 34 });
      c.poly([[7.4, 12], [11, 12.4], [10.6, 19], [8.4, 17]], WHITE, { texture: 0.3, seed: 35, puff: 0.5 });
    }
  },
  front: (c, d) => {
    c.capsule(d === 2 ? 18 : 20, 9, 0.8, d === 2 ? 18 : 20, 31, 0.8, BROWN, { edge: false });
    c.ellipse(d === 2 ? 18 : 20, 8, 1.8, 1.8, ramp(0x2a7a8a, 0x5ad0e0, 0xe8ffff, 3), { edge: false });
    c.rect(d === 2 ? 8 : 7, 21.4, d === 2 ? 8 : 10, 1, 0xe0b030);
  },
};

/** Guard: steel helmet and armour, blue tabard, red cape and a spear. */
const TABARD = ramp(0x14285a, 0x2c5cb0, 0x78a8f0, 4);
export const GUARD: Look = {
  skin: SKIN,
  top: STEEL,
  pants: ramp(0x1c222e, 0x4a5466, 0x8a96aa, 4),
  shoes: ramp(0x1a1008, 0x4a3020, 0x8a6a4a, 3),
  behind: (c, d) => {
    c.capsule(20.5, 3, 0.8, 20.5, 31, 0.8, BROWN, { edge: false });
    c.poly([[19, 4], [20.5, 0], [22, 4]], STEEL, { flat: 0.3, edge: false });
    if (d === 1) c.poly([[7, 16], [17, 16], [19, 29], [5, 29]], ramp(0x501010, 0xb02828, 0xf06a5a, 4), { texture: 0.2, seed: 40, puff: 0.5 });
    else if (d === 2) c.poly([[14, 16], [18, 17], [20, 27], [14, 26]], ramp(0x501010, 0xb02828, 0xf06a5a, 4), { puff: 0.5 });
  },
  hair: (c, d) => {
    c.ellipse(d === 2 ? 12.6 : 12, 7.4, 7.2, 5.4, STEEL, { texture: 0.1, seed: 41 });
    if (d === 0) { c.rect(11.2, 7.6, 1.6, 4.6, 0x3a4252); c.ellipse(6.2, 11.2, 1.5, 2.6, STEEL); c.ellipse(17.8, 11.2, 1.5, 2.6, STEEL); }
    else if (d === 1) c.ellipse(12, 12, 5.6, 2.6, STEEL);
    else c.poly([[8, 8], [4.6, 11], [8, 12]], STEEL, { puff: 0.7 });
  },
  front: (c, d) => { if (d === 0) { c.poly([[9, 16], [15, 16], [14, 24], [10, 24]], TABARD, { puff: 0.4, edge: false }); c.rect(11.4, 17, 1.2, 5, 0xe0b030); } },
};

/** Merchant: green tunic and brown vest, a feathered hat and a huge backpack. */
export const MERCHANT: Look = {
  skin: SKIN,
  top: ramp(0x1c4a2a, 0x3a8a4a, 0x88d090),
  pants: ramp(0x3a2a1a, 0x6a4a2a, 0xa88858, 4),
  shoes: BROWN,
  behind: (c, d) => {
    const big = d === 1 ? 7.6 : d === 2 ? 4.6 : 0;
    if (big) c.ellipse(d === 2 ? 15.4 : 12, d === 1 ? 19 : 18.6, big, d === 1 ? 7.4 : 6.6, ramp(0x4a2c14, 0x9a6a34, 0xd8a868, 4), { texture: 0.3, seed: 50 });
    if (d === 1 || d === 2) c.ellipse(d === 2 ? 16 : 12, 11.4, 4, 2.2, ramp(0x7a5a8a, 0xb894c8, 0xf0d8f8, 3), { flat: 0.4 });
  },
  hair: (c, d) => {
    const hat = ramp(0x2c1a10, 0x6a4424, 0xb07a40, 4);
    if (d === 2) { c.ellipse(11.6, 7.6, 8.6, 2.4, hat); c.ellipse(12.4, 5.2, 4.8, 3.6, hat); }
    else { c.ellipse(12, 7.4, 9, 2.5, hat); c.ellipse(12, 5.2, 5, 3.8, hat); }
    c.poly([[14, 5], [21, 1], [18, 5]], ramp(0x701818, 0xd04040, 0xff9a8a, 3), { puff: 0.8, flat: 0.3 });
    if (d === 0) c.rect(9.4, 13.4, 5.2, 1, 0x4a2c14);
  },
  front: (c, d) => { if (d === 0) c.poly([[8.6, 16], [15.4, 16], [14.4, 24], [9.6, 24]], ramp(0x3a2214, 0x7a4c28, 0xb88050, 4), { flat: 0.3, edge: false }); },
};

/** Miner: yellow hard hat with a lamp, tan overalls, a pickaxe on the shoulder. */
const HELM = ramp(0x8a5a00, 0xe8b020, 0xfff088, 4);
export const MINER: Look = {
  skin: SKIN_DARK,
  top: ramp(0x3a4a5a, 0x6a7e92, 0xb0c4d8),
  pants: ramp(0x5a3a18, 0xa87a3c, 0xe8c27c, 4),
  shoes: ramp(0x1a1008, 0x4a3020, 0x8a6a4a, 3),
  behind: (c) => {
    c.capsule(19.6, 9, 0.9, 19.6, 29, 0.9, BROWN, { edge: false });
    c.poly([[14.4, 9.5], [24, 8], [24, 11], [19.6, 11.6], [14.4, 11.6]], STEEL, { puff: 0.6, flat: 0.3 });
  },
  hair: (c, d) => {
    c.ellipse(d === 2 ? 12.6 : 12, 6.6, 7.2, 5, HELM, { texture: 0.1, seed: 60 });
    c.ellipse(12, 8.8, 8, 1.5, HELM, { bias: -0.5 });
    if (d === 0) c.ellipse(12, 5.6, 1.9, 1.7, ramp(0xa08000, 0xffe860, 0xffffff, 3), { edge: false, flat: 0.3 });
    if (d === 2) c.ellipse(7.2, 6.4, 1.6, 1.5, ramp(0xa08000, 0xffe860, 0xffffff, 3), { edge: false, flat: 0.3 });
  },
  front: (c, d) => { if (d === 0) { c.rect(8.4, 14.6, 1.2, 6, 0xa87a3c); c.rect(14.4, 14.6, 1.2, 6, 0xa87a3c); c.poly([[8.6, 19], [15.4, 19], [15.4, 25], [8.6, 25]], ramp(0x5a3a18, 0xa87a3c, 0xe8c27c, 4), { flat: 0.3, edge: false }); } },
};

/** Villager: a light neutral outfit so the NPC's tint colours it; used for every other NPC. */
const HAIR_BROWN = ramp(0x2c1a10, 0x6a4020, 0xa87a40, 3);
export const VILLAGER: Look = {
  skin: SKIN,
  top: ramp(0x8a8470, 0xd8d0b8, 0xfffcec),
  pants: ramp(0x6a6454, 0xa8a088, 0xd8d0b8, 4),
  shoes: ramp(0x3a2a1a, 0x6a4a2a, 0xa88858, 3),
  hair: (c, d) => {
    if (d === 0) { c.ellipse(12, 6.2, 7, 4.6, HAIR_BROWN, { texture: 0.3, seed: 70 }); c.ellipse(6.4, 10.4, 1.6, 2.6, HAIR_BROWN); c.ellipse(17.6, 10.4, 1.6, 2.6, HAIR_BROWN); }
    else if (d === 1) c.ellipse(12, 8.6, 7, 6.2, HAIR_BROWN, { texture: 0.3, seed: 71 });
    else c.ellipse(13.4, 8, 6.6, 5.4, HAIR_BROWN, { texture: 0.3, seed: 72 });
  },
  front: (c, d) => { if (d === 0) { c.rect(8.6, 21.4, 6.8, 1.2, 0x8a6a3a); } },
};

export const LOOKS: Record<string, Look> = {
  player: PLAYER, "npc-elder": ELDER, "npc-guard": GUARD, "npc-merchant": MERCHANT, "npc-miner": MINER, "npc-villager": VILLAGER,
};
void GOLD;
