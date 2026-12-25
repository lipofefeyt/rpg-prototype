import Phaser from "phaser";
import { applyScreenScale, LOGICAL_W, LOGICAL_H, SCREEN_K } from "@/config";
import { BATTLE_SPECIES, playFighterAnim, setFighter } from "@/gfx/battleSprites";

const COLS = 7;

/**
 * Art review screen, only reachable in builds made with VITE_ART_GALLERY=1: every fighter on a
 * grid; tap anywhere to see their attacks.
 */
export class GalleryScene extends Phaser.Scene {
  constructor() { super({ key: "GalleryScene" }); }

  create() {
    applyScreenScale(this);
    const W = LOGICAL_W, H = LOGICAL_H;
    this.add.rectangle(0, 0, W, H, 0x5a8c3a).setOrigin(0);
    const cw = W / COLS, ch = H / Math.ceil(BATTLE_SPECIES.length / COLS);
    const fighters = BATTLE_SPECIES.map((id, i) => {
      const x = Math.round((i % COLS) * cw + cw / 2), y = Math.round(Math.floor(i / COLS) * ch + ch - 16);
      const spr = this.add.sprite(x, y, "");
      setFighter(this, spr, id, Math.round((SCREEN_K * 4) / 3));
      playFighterAnim(spr, "idle");
      this.add.text(x, y + 3, `${id}`, { fontSize: "10px", color: "#ffffff", fontFamily: "monospace" }).setOrigin(0.5, 0);
      return spr;
    });
    this.input.on("pointerdown", () => {
      for (const spr of fighters) {
        playFighterAnim(spr, "swing", 500);
        spr.chain([`${spr.texture.key}-recover`, `${spr.texture.key}-idle`]);
      }
    });
  }
}
