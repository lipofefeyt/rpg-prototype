import Phaser from "phaser";
import type { Direction } from "@/types";
import type { TouchState } from "@/systems/touchInput";
import { vibrate } from "@/systems/haptics";
import { BASE_WIDTH, SAFE_INSET_X, LOGICAL_W, LOGICAL_H, SCREEN_K } from "@/config";

const PANEL_FILL   = 0x08081a;
const PANEL_ALPHA  = 0.55;
const STROKE_COLOR = 0x4488ff;
const LABEL_STYLE  = { fontSize: "13px", color: "#aaccff", fontFamily: "monospace", fontStyle: "bold" };
const DEPTH = 90; // below DialogueBox (100), above the world

// Sizes in logical px (on a Galaxy S25, 5.5 of them are a millimetre).
const STICK_R   = 44;
const LEASH     = 36;  // the base follows a thumb that goes further than this; shorter turns sooner
const KNOB_R    = 19;
const DEAD_ZONE = 7;   // a resting thumb doesn't walk
const RUN_AT    = 29, WALK_AT = 23; // the gap keeps a thumb near the line from flickering between the two
/** The other axis must be this much stronger to turn, so a thumb near a diagonal doesn't flicker. */
const TURN_BIAS = 1.1;
/** Beyond this share of the main axis, the other axis counts as "also this way" (about 20 degrees). */
const SIDE_SHARE = 0.36;
/** The stick appears under any touch left of this share of the screen. */
const STICK_ZONE = 0.5;

const ACTION_R = 32, MENU_W = 52, MENU_H = 34;
const BUTTON_SLOP = 10; // buttons also react this close to their edge

const TAP_MS = 300, TAP_MOVE = 8;

const ARROWS: Record<Direction, { x: number; y: number; label: string }> = {
  up:    { x: 0,  y: -1, label: "▲" },
  down:  { x: 0,  y: 1,  label: "▼" },
  left:  { x: -1, y: 0,  label: "◀" },
  right: { x: 1,  y: 0,  label: "▶" },
};

/**
 * On-screen stick + action and menu buttons, drawn fixed to the camera. The stick has no fixed
 * place: it appears wherever the left thumb lands and follows it, so there is nothing to miss.
 * Writes into the shared TouchState (touchInput.ts) rather than calling
 * into WorldScene directly - WorldScene reads that state in its own
 * update() loop alongside the keyboard, exactly like an extra input
 * device. Keeps this module ignorant of world/battle game logic.
 */
export class TouchControls {
  private readonly state: TouchState;
  private visible = true;

  private readonly home: { x: number; y: number };
  private readonly stick: Phaser.GameObjects.Container;
  private readonly knob: Phaser.GameObjects.Arc;
  private readonly arrows = {} as Record<Direction, Phaser.GameObjects.Text>;
  private readonly action: { x: number; y: number };
  private readonly menu: { x: number; y: number };
  private readonly buttonParts: (Phaser.GameObjects.Shape | Phaser.GameObjects.Text)[];

  private thumb: Phaser.Input.Pointer | null = null; // the pointer holding the stick
  private axis: "x" | "y" = "x";
  /** Pointers that came down on the world rather than on a button, and so may turn out to be taps. */
  private readonly touches = new Set<number>();

  constructor(scene: Phaser.Scene, state: TouchState) {
    this.state = state;
    // On wide screens (phones) keep the controls clear of the camera cutout / rounded corners.
    const edge = LOGICAL_W > BASE_WIDTH ? SAFE_INSET_X : 10;

    this.home = { x: edge + STICK_R + 6, y: LOGICAL_H - 14 - STICK_R };
    this.knob = scene.add.circle(0, 0, KNOB_R, STROKE_COLOR, 0.45).setStrokeStyle(2, 0xaaccff, 0.9);
    const parts: Phaser.GameObjects.GameObject[] = [
      scene.add.circle(0, 0, STICK_R, PANEL_FILL, PANEL_ALPHA).setStrokeStyle(2, STROKE_COLOR, 1),
    ];
    for (const dir of Object.keys(ARROWS) as Direction[]) {
      const a = ARROWS[dir];
      this.arrows[dir] = scene.add.text(a.x * (STICK_R - 10), a.y * (STICK_R - 10), a.label, LABEL_STYLE).setOrigin(0.5);
      parts.push(this.arrows[dir]);
    }
    this.stick = scene.add.container(this.home.x, this.home.y, [...parts, this.knob]).setDepth(DEPTH);

    this.action = { x: LOGICAL_W - edge - ACTION_R, y: LOGICAL_H - 14 - ACTION_R };
    this.menu = { x: LOGICAL_W - edge - MENU_W / 2, y: 10 + MENU_H / 2 };
    this.buttonParts = [
      scene.add.circle(this.action.x, this.action.y, ACTION_R, PANEL_FILL, PANEL_ALPHA).setStrokeStyle(2, STROKE_COLOR, 1),
      scene.add.text(this.action.x, this.action.y, "A", LABEL_STYLE).setOrigin(0.5),
      scene.add.rectangle(this.menu.x, this.menu.y, MENU_W, MENU_H, PANEL_FILL, PANEL_ALPHA).setStrokeStyle(2, STROKE_COLOR, 1),
      scene.add.text(this.menu.x, this.menu.y, "MENU", { ...LABEL_STYLE, fontSize: "9px" }).setOrigin(0.5),
    ];
    for (const o of this.buttonParts) o.setDepth(DEPTH);

    this.release();
    scene.input.on("pointerdown", this.onDown, this);
    scene.input.on("pointerup", this.onUp, this);
  }

  private onDown(p: Phaser.Input.Pointer): void {
    if (!this.visible) return;
    const x = p.x / SCREEN_K, y = p.y / SCREEN_K;
    if (Math.hypot(x - this.action.x, y - this.action.y) <= ACTION_R + BUTTON_SLOP) {
      this.state.actionPressed = true;
      vibrate();
      return;
    }
    if (Math.abs(x - this.menu.x) <= MENU_W / 2 + BUTTON_SLOP && Math.abs(y - this.menu.y) <= MENU_H / 2 + BUTTON_SLOP) {
      this.state.menuPressed = true;
      vibrate();
      return;
    }
    this.touches.add(p.id);
    if (!this.thumb && x < LOGICAL_W * STICK_ZONE) {
      this.thumb = p;
      this.stick.setPosition(x, y).setAlpha(1);
    }
  }

  private onUp(p: Phaser.Input.Pointer): void {
    if (p === this.thumb) this.release();
    if (!this.touches.delete(p.id) || p.upTime - p.downTime > TAP_MS) return;
    if (Math.hypot(p.x - p.downX, p.y - p.downY) <= TAP_MOVE * SCREEN_K) this.state.tap = { x: p.x, y: p.y };
  }

  /** Lets go of the stick, which returns to its resting place. */
  private release(): void {
    this.thumb = null;
    this.state.dirs = [];
    this.state.run = false;
    this.stick.setPosition(this.home.x, this.home.y).setAlpha(0.6);
    this.knob.setPosition(0, 0);
    this.lightArrows();
  }

  /** Call every frame: reads the stick from where the thumb is now. */
  poll(): void {
    const p = this.thumb;
    if (!p) return;
    if (!p.isDown) { this.release(); return; } // the "up" can get lost, e.g. in an app switch

    const x = p.x / SCREEN_K, y = p.y / SCREEN_K;
    let dx = x - this.stick.x, dy = y - this.stick.y;
    const dist = Math.hypot(dx, dy);
    if (dist > LEASH) { // drag the base along, so turning back never needs a long way through the middle
      dx *= LEASH / dist;
      dy *= LEASH / dist;
      this.stick.setPosition(x - dx, y - dy);
    }
    this.knob.setPosition(dx, dy);

    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (dist < DEAD_ZONE) {
      this.state.dirs = [];
      this.state.run = false;
    } else {
      if (!this.state.dirs.length) this.axis = ax >= ay ? "x" : "y";
      else if (this.axis === "x" ? ay > ax * TURN_BIAS : ax > ay * TURN_BIAS) this.axis = this.axis === "x" ? "y" : "x";
      const across: Direction = dx < 0 ? "left" : "right", along: Direction = dy < 0 ? "up" : "down";
      this.state.dirs = this.axis === "x"
        ? (ay > ax * SIDE_SHARE ? [across, along] : [across])
        : (ax > ay * SIDE_SHARE ? [along, across] : [along]);
      this.state.run = dist >= (this.state.run ? WALK_AT : RUN_AT);
    }
    this.lightArrows();
  }

  private lightArrows(): void {
    for (const dir of Object.keys(this.arrows) as Direction[]) this.arrows[dir].setAlpha(this.state.dirs[0] === dir ? 1 : 0.45);
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    // A thumb still down when the controls go away (a fight or conversation starting) must press
    // again afterwards, so no direction is ever left stuck on.
    if (!visible) { this.release(); this.touches.clear(); this.state.tap = null; }
    this.stick.setVisible(visible);
    for (const o of this.buttonParts) o.setVisible(visible);
  }
}
