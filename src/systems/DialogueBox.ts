import Phaser from "phaser";
import { drawPanel } from "@/gfx/panel";
import { playSfx } from "@/audio/sound";
import { LOGICAL_W, LOGICAL_H, SIDE_INSET } from "@/config";

const PAD           = 13;
const BOX_H         = 84; // three lines
const MARGIN        = 8;
const SPEAKER_H     = 26;
const SPEAKER_GAP   = 3;
const CHAR_DELAY_MS = 26;

export class DialogueBox {
  private readonly scene: Phaser.Scene;
  private readonly panel: Phaser.GameObjects.Graphics;
  private readonly textObj: Phaser.GameObjects.Text;
  private readonly arrow: Phaser.GameObjects.Text;
  private readonly speakerPanel: Phaser.GameObjects.Graphics;
  private readonly speakerLabel: Phaser.GameObjects.Text;
  private readonly speakerY: number;

  private pages: string[] = [];
  private pageIndex = 0;
  private isTyping = false;
  private fullText = "";
  private typeTimer?: Phaser.Time.TimerEvent;
  private arrowTween?: Phaser.Tweens.Tween;
  private hasSpeaker = false;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    const W    = LOGICAL_W;
    const H    = LOGICAL_H;
    const boxW = W - SIDE_INSET * 2;
    const boxX = SIDE_INSET;
    const boxY = H - BOX_H - MARGIN;

    // ── Speaker name panel ───────────────────────────────────────────────────
    this.speakerY = boxY - SPEAKER_H - SPEAKER_GAP;
    this.speakerPanel = scene.add.graphics();
    this.speakerLabel = scene.add.text(boxX + PAD, this.speakerY + SPEAKER_H / 2, "", {
      fontSize: "13px",
      color: "#aaccff",
      fontFamily: "monospace",
    }).setOrigin(0, 0.5);

    // ── Main dialogue panel ──────────────────────────────────────────────────
    this.panel = scene.add.graphics();
    drawPanel(this.panel, boxX, boxY, boxW, BOX_H, { cut: 2, fill: 0x08081a, fillAlpha: 0.95, border: 0x4a7ee0 });

    this.textObj = scene.add.text(boxX + PAD, boxY + PAD, "", {
      fontSize: "13px",
      color: "#e8eeff",
      fontFamily: "monospace",
      wordWrap: { width: boxW - PAD * 2 - 16 },
      lineSpacing: 4,
    });

    this.arrow = scene.add.text(boxX + boxW - 22, boxY + BOX_H - 24, "▼", {
      fontSize: "13px",
      color: "#88aaff",
      fontFamily: "monospace",
    }).setVisible(false);

    const depth = 100;
    [this.speakerPanel, this.speakerLabel, this.panel, this.textObj, this.arrow]
      .forEach(o => o.setDepth(depth));

    this.setVisible(false);
  }

  get visible(): boolean { return this.panel.visible; }

  show(pages: string[], speaker?: string): void {
    this.pages = pages;
    this.pageIndex = 0;
    this.hasSpeaker = !!speaker;
    this.speakerLabel.setText(speaker ?? "");
    this.speakerPanel.clear();
    drawPanel(this.speakerPanel, SIDE_INSET, this.speakerY, this.speakerLabel.width + PAD * 2, SPEAKER_H,
      { cut: 2, fill: 0x08081a, fillAlpha: 0.96, border: 0x4a7ee0 });
    this.setVisible(true);
    this.typePage(pages[0]);
  }

  advance(): void {
    if (this.isTyping) {
      this.skipTypewriter();
      return;
    }
    playSfx(this.scene, "move");
    this.pageIndex++;
    if (this.pageIndex < this.pages.length) {
      this.typePage(this.pages[this.pageIndex]);
    } else {
      this.close();
    }
  }

  close(): void {
    this.typeTimer?.remove();
    this.arrowTween?.stop();
    this.setVisible(false);
    this.scene.game.events.emit("dialogue:done");
  }

  // ── Private ─────────────────────────────────────────────────────────────────

  private typePage(page: string): void {
    // Wrap the whole page first: otherwise a word starts on one line and jumps to the next as it is typed.
    const text = this.textObj.getWrappedText(page).join("\n");
    this.fullText = text;
    this.isTyping = true;
    this.textObj.setText("");
    this.arrowTween?.stop();
    this.arrow.setVisible(false).setAlpha(1);

    this.typeTimer?.remove();
    let i = 0;
    this.typeTimer = this.scene.time.addEvent({
      delay: CHAR_DELAY_MS,
      repeat: text.length - 1,
      callback: () => {
        i++;
        this.textObj.setText(text.slice(0, i));
        if (i % 3 === 1 && text[i - 1].trim()) playSfx(this.scene, "text");
        if (i >= text.length) this.onPageComplete();
      },
    });
  }

  private skipTypewriter(): void {
    this.typeTimer?.remove();
    this.textObj.setText(this.fullText);
    this.isTyping = false;
    this.onPageComplete();
  }

  private onPageComplete(): void {
    this.isTyping = false;
    this.arrow.setVisible(true);
    this.arrowTween = this.scene.tweens.add({
      targets: this.arrow,
      alpha: 0.2,
      duration: 420,
      yoyo: true,
      repeat: -1,
    });
  }

  private setVisible(v: boolean): void {
    this.panel.setVisible(v);
    this.textObj.setVisible(v);
    this.arrow.setVisible(v && !this.isTyping);
    this.speakerPanel.setVisible(v && this.hasSpeaker);
    this.speakerLabel.setVisible(v && this.hasSpeaker);
  }
}
