import Phaser from "phaser";
import { genCreatureSprites } from "@/gfx/creatureSprites";
import { genCharacterSheets } from "@/gfx/characterSheets";

// Tileset — 32×48 texture, 2 cols × 3 rows of 16×16 tiles
//   0: grass  1: tree  2: path  3: water  4: tall-grass  5: cave-floor
//
// Character spritesheets are built in gfx/characterSheets.ts: 3 frames x 4 directions,
//   col 0=idle  col 1=walkA  col 2=walkB;  row 0=down  row 1=up  row 2=left  row 3=right
//   frame index = row*3 + col  (DOWN-idle=0 ... RIGHT-walkB=11)

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: "BootScene" });
  }

  create() {
    this.genTileset();
    genCharacterSheets(this); // player + NPC walk cycles (src/gfx/pixelart/characters.ts)
    genCreatureSprites(this);
    this.scene.start("PreloadScene");
  }

  // ── Tileset ──────────────────────────────────────────────────────────────────

  private genTileset(): void {
    const g = this.add.graphics();
    const R = (c: number, x: number, y: number, w: number, h: number) => {
      g.fillStyle(c); g.fillRect(x, y, w, h);
    };

    // Tile 0 — Grass (natural scattered texture, no checkerboard)
    R(0x558c32,  0,  0, 16, 16);
    R(0x68aa3e,  0,  0,  4,  3); R(0x68aa3e,  7,  1,  5,  2);
    R(0x68aa3e, 13,  4,  3,  4); R(0x68aa3e,  1,  8,  3,  3);
    R(0x68aa3e,  5, 10,  4,  2); R(0x68aa3e, 10, 12,  5,  3);
    R(0x3d6820,  0,  5,  2,  4); R(0x3d6820,  5,  6,  3,  3);
    R(0x3d6820, 10,  7,  2,  3); R(0x3d6820,  3, 13,  4,  3);
    R(0x7fd052,  2,  1,  1,  1); R(0x7fd052,  9,  3,  1,  1);
    R(0x7fd052, 14,  8,  1,  1); R(0x7fd052,  6, 12,  1,  1);

    // Tile 1 — Tree (layered canopy + trunk)
    R(0x1e4a0a, 16,  0, 16, 16);
    R(0x2e6a14, 18,  0, 12,  5); R(0x3a7c1e, 17,  3, 14,  6);
    R(0x2e6a14, 19,  8, 10,  4);
    R(0x4a9a2c, 20,  1,  3,  2); R(0x4a9a2c, 26,  2,  4,  2);
    R(0x4a9a2c, 22,  5,  3,  2); R(0x4a9a2c, 19,  8,  2,  2);
    R(0x4a9a2c, 27,  7,  2,  3);
    R(0x7a4a1a, 22, 11,  4,  5); R(0x5a3a0a, 22, 11,  1,  5);

    // Tile 2 — Path (warm dirt with groove lines and pebbles)
    R(0xc0a070,  0, 16, 16, 16);
    R(0xa08858,  0, 19, 16,  1); R(0xa08858,  0, 24, 16,  1);
    R(0xa08858,  0, 29, 16,  1);
    R(0xd4b880,  0, 16, 16,  1); R(0xd4b880,  1, 18,  3,  2);
    R(0xd4b880, 10, 23,  2,  2); R(0xd4b880,  5, 27,  3,  1);
    R(0x907050,  4, 20,  1,  1); R(0x907050, 11, 17,  1,  1);
    R(0x907050,  2, 26,  1,  1); R(0x907050, 13, 25,  1,  1);

    // Tile 3 — Water (deep blue with waves and sparkles)
    R(0x1a5a88, 16, 16, 16, 16); R(0x1a6899, 16, 16, 16,  5);
    R(0x3088bb, 17, 19,  8,  1); R(0x3088bb, 23, 21,  7,  1);
    R(0x3088bb, 17, 23,  5,  1); R(0x3088bb, 22, 26,  8,  1);
    R(0x3088bb, 16, 28,  6,  1);
    R(0x99ddef, 26, 17,  1,  1); R(0x99ddef, 21, 20,  1,  1);
    R(0x99ddef, 16, 25,  1,  1); R(0x99ddef, 29, 24,  1,  1);
    R(0x0f3a55, 16, 29, 16,  3);

    // Tile 4 — Tall Grass (encounter zone, blade clusters)
    R(0x3a6518,  0, 32, 16, 16);
    R(0x5aa030,  1, 42,  2,  6); R(0x5aa030,  3, 40,  2,  8);
    R(0x5aa030,  6, 38,  2, 10); R(0x5aa030,  8, 41,  2,  7);
    R(0x5aa030, 11, 39,  2,  9); R(0x5aa030, 13, 42,  2,  6);
    R(0x78cc44,  1, 42,  2,  1); R(0x78cc44,  3, 40,  2,  1);
    R(0x78cc44,  6, 38,  2,  1); R(0x78cc44,  8, 41,  2,  1);
    R(0x78cc44, 11, 39,  2,  1); R(0x78cc44, 13, 42,  2,  1);

    // Tile 5 — Cave Floor (dark stone, used inside cave zone)
    R(0x2a2535, 16, 32, 16, 16);
    R(0x3a3545, 16, 33,  6,  4); R(0x3a3545, 24, 36,  7,  5);
    R(0x3a3545, 17, 41,  5,  4); R(0x3a3545, 25, 43,  6,  4);
    R(0x1a1525, 19, 32,  1,  5); R(0x1a1525, 16, 38,  7,  1);
    R(0x1a1525, 27, 35,  1,  6); R(0x1a1525, 22, 41,  1,  7);
    R(0x4a4555, 16, 32, 16,  1); R(0x4a4555, 16, 38,  6,  1);

    g.generateTexture("tileset", 32, 48);
    g.destroy();
  }
}
