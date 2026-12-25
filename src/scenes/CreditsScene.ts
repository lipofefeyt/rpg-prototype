import Phaser from "phaser";
import { playSfx } from "@/audio/sound";
import { BASE_WIDTH, GAME_HEIGHT, LOGICAL_H, centerFixedLayout } from "@/config";
import ART_CREDITS from "@/data/artCredits.json";

const SCROLL_SPEED = 0.018; // logical px per ms

/** Who made the art (their licences ask for it to be shown). Scrolls by itself; a tap or any key goes back. */
export class CreditsScene extends Phaser.Scene {
  private roll!: Phaser.GameObjects.Container;
  private rollH = 0;

  constructor() { super({ key: "CreditsScene" }); }

  create() {
    centerFixedLayout(this);
    const W = BASE_WIDTH;
    this.roll = this.add.container(0, 40);
    let y = 0;
    const line = (text: string, size: number, color: string, gap: number) => {
      const t = this.add.text(W / 2, y, text, {
        fontSize: `${size}px`, color, fontFamily: "monospace", align: "center", lineSpacing: 3, wordWrap: { width: W - 60 },
      }).setOrigin(0.5, 0);
      this.roll.add(t);
      y += t.height + gap;
    };
    line("EMBERHOLD", 16, "#ffcc66", 18);
    line("Characters and monsters are based on art by", 10, "#7f8fbf", 14);
    for (const c of ART_CREDITS) {
      line(c.title, 11, "#aaccff", 3);
      line(c.authors.join(", "), 10, "#e8eeff", 3);
      line(c.licences.join(", "), 9, "#7f8fbf", 14);
    }
    line("The art was recoloured, combined and cropped.\nEvery part and its page: CREDITS.md at\ngithub.com/lipofefeyt/rpg-prototype", 9, "#7f8fbf", 14);
    line("Font", 11, "#aaccff", 3);
    line("DotGothic16 by Fontworks Inc.", 10, "#e8eeff", 3);
    line("SIL Open Font License 1.1", 9, "#7f8fbf", 0);
    this.rollH = y;

    let leaving = false;
    const back = () => {
      if (leaving) return;
      leaving = true;
      playSfx(this, "back");
      this.scene.start("TitleScene");
    };
    this.time.delayedCall(300, () => {
      this.input.on("pointerdown", back);
      this.input.keyboard!.on("keydown", back);
    });
    this.cameras.main.fadeIn(300, 0, 0, 0);
  }

  update(_time: number, delta: number) {
    this.roll.y -= delta * SCROLL_SPEED;
    const over = (LOGICAL_H - GAME_HEIGHT) / 2; // the layout is centred in a taller screen
    if (this.roll.y < -this.rollH - over) this.roll.y = GAME_HEIGHT + over;
  }
}
