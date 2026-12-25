import Phaser from "phaser";
import { anchor, playEntrance, playSendIn, playAttack, playBuff, playHit, playFaint, playTamed, playWobble } from "@/gfx/spriteAnim";
import { drawPanel, drawHpBar, shadeColor } from "@/gfx/panel";
import { recordBoss, recordDefeat, recordTame } from "@/systems/quests";
import { BOSSES, bossFlag, type BossDef } from "@/data/bosses";
import { EQUIPMENT, canEquip, classOf, goldReward, rollGearDrop } from "@/data/equipment";
import { makeBoss, makeBattleCreature, gainExp, SPECIES, type BattleCreature, type StatusCondition } from "@/data/creatures";
import { FALLBACK_MOVE, MOVES, type MoveDef } from "@/data/moves";
import {
  CONDITION_MOVES, STAGE_MOVES, applyStageEffect, calcDamage, fleeChance, newStages, pickEnemyMove, rollHit, type Stages,
} from "@/systems/battleRules";
import { ITEMS } from "@/data/items";
import { playSfx } from "@/audio/sound";
import { playMusic } from "@/audio/music";
import type { SfxName } from "@/audio/sfx";
import { MAX_PARTY_SIZE, blackout, setFlag, addGold, addToInventory, getParty, setParty, getInventory, setInventory, reclaimGear } from "@/systems/playerState";
import { autosave } from "@/systems/saveLoad";
import type { WorldScene } from "@/scenes/WorldScene";
import { castShadow, followShadow, setFighter, shootsFromAfar } from "@/gfx/battleSprites";
import {
  BACK, CELLS, FIELD_H, HORIZON_Y, HP_BAR_H, PLAYER_HP, PLAYER_POS, TEXT, WILD_HP, WILD_POS, inside,
} from "@/gfx/battleLayout";
import { LOGICAL_H, LOGICAL_W, applyScreenScale, attachFpsOverlay } from "@/config";


const BAR_COLOR = 0x090916;

/** Sky / ground / horizon line / shadow colours per zone. */
const BATTLE_BACKDROPS: Record<string, { sky: number; ground: number; horizon: number; shadow: number }> = {
  overworld: { sky: 0x87ceeb, ground: 0x5a8e3a, horizon: 0x3a6a1a, shadow: 0x336633 },
  cave:      { sky: 0x1c1228, ground: 0x3a2a2a, horizon: 0x2a1a3a, shadow: 0x2a1a2a },
  forest:    { sky: 0x3d6a4a, ground: 0x2e5a2e, horizon: 0x1e4a1e, shadow: 0x1a3a1a },
  plains:    { sky: 0xa8d8f0, ground: 0xa89848, horizon: 0x8a7a30, shadow: 0x7a6a28 },
};

export interface BattleInitData {
  wildSpeciesId: number;
  wildLevel: number;
  /** Set for boss fights: no fleeing or taming, scaled stats, enrage phase. */
  bossId?: string;
  zoneId: string;
}

type BattleState = "menu" | "move-select" | "item-select" | "party-select" | "party-select-forced" | "release-select";

/** A battle message, optionally with a sound that plays as it appears. */
type Line = string | { text: string; sfx: SfxName };

/** One slot in the generic 2x2 selectable button grid (moves / items / party). */
interface GridEntry {
  label: string;
  sublabel: string;
  enabled: boolean;
  typeColor?: number;
}

const STATUS_APPLIED_MSG: Record<StatusCondition, (name: string) => string> = {
  paralysis: (n) => `${n} was paralyzed! It may be unable to move!`,
  poison:    (n) => `${n} was poisoned!`,
  sleep:     (n) => `${n} fell asleep!`,
  burn:      (n) => `${n} was burned!`,
  freeze:    (n) => `${n} was frozen solid!`,
};

export class BattleScene extends Phaser.Scene {
  private battleInit!: BattleInitData;
  private wild!: BattleCreature;
  private boss?: BossDef;
  private enraged = false;
  private failedFlees = 0;
  // Temporary stat changes; the player's side resets whenever a different fighter steps in.
  private wildStages: Stages = newStages();
  private pcStages: Stages = newStages();

  private party!: BattleCreature[];
  private activeIndex = 0;
  private get pc(): BattleCreature { return this.party[this.activeIndex]; }

  private itemIds: string[] = []; // in-stock item ids backing the current item-select grid

  private wildSprite!: Phaser.GameObjects.Sprite;
  private pcSprite!: Phaser.GameObjects.Sprite;
  private pcShadow!: Phaser.GameObjects.Ellipse;
  private wildShadow!: Phaser.GameObjects.Ellipse;

  private wildHpFill!: Phaser.GameObjects.Graphics;
  private pcHpFill!: Phaser.GameObjects.Graphics;
  private pcHpText!: Phaser.GameObjects.Text;
  private pcNameText!: Phaser.GameObjects.Text;
  private pcLevelText!: Phaser.GameObjects.Text;

  private msgText!: Phaser.GameObjects.Text;
  private btnGfx!: Phaser.GameObjects.Graphics;
  private backBtn!: Phaser.GameObjects.Rectangle;
  private backLabel!: Phaser.GameObjects.Text;
  private btnLabels: Phaser.GameObjects.Text[] = [];

  // Generic 2x2 selectable grid, reused for move-select / item-select / party-select.
  private gridGfx!: Phaser.GameObjects.Graphics;
  private gridLabels: Phaser.GameObjects.Text[] = [];
  private gridSubLabels: Phaser.GameObjects.Text[] = [];
  private gridEntries: GridEntry[] = [];
  private onGridConfirm: ((index: number) => void) | null = null;
  private onGridCancel: (() => void) | null = null;

  private state: BattleState = "menu";
  private cursor = 0;

  private msgCallback: (() => void) | null = null;
  private msgWaiting = false;

  private zKey!: Phaser.Input.Keyboard.Key;
  private xKey!: Phaser.Input.Keyboard.Key;
  private upKey!: Phaser.Input.Keyboard.Key;
  private downKey!: Phaser.Input.Keyboard.Key;
  private leftKey!: Phaser.Input.Keyboard.Key;
  private rightKey!: Phaser.Input.Keyboard.Key;

  constructor() { super({ key: "BattleScene" }); }

  init(d: BattleInitData) { this.battleInit = d; }

  create() {
    // See handleShutdown() for why this registration (not just a same-named
    // method) is required - re-registered each battle since create() re-runs
    // on the same reused Scene instance each time, but this listener only fires once.
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);

    const { wildSpeciesId, wildLevel, zoneId, bossId } = this.battleInit;
    this.boss = bossId ? BOSSES[bossId] : undefined;
    this.enraged = false;
    this.failedFlees = 0;
    this.wildStages = newStages();
    this.pcStages = newStages();
    this.wild = this.boss ? makeBoss(this.boss) : makeBattleCreature(wildSpeciesId, wildLevel);

    playMusic(this, this.boss ? "boss" : "battle");

    this.party = getParty(this.game);
    if (this.party.length === 0) {
      // Safety fallback only - StarterScene always seeds the party on confirm.
      const starterSpeciesId = (this.game.registry.get("starterSpeciesId") as number | undefined) ?? 7;
      this.party = [makeBattleCreature(starterSpeciesId, 5)];
    }
    this.activeIndex = Math.max(0, this.party.findIndex(c => c.currentHp > 0));

    applyScreenScale(this).setBackgroundColor(BAR_COLOR);
    const bg = BATTLE_BACKDROPS[zoneId] ?? BATTLE_BACKDROPS.overworld;

    // Background: the sky pales towards the horizon and the ground darkens towards the viewer
    const field = this.add.graphics();
    this.fillBands(field, 0, HORIZON_Y, bg.sky, -0.12, 0.25);
    this.fillBands(field, HORIZON_Y, FIELD_H, bg.ground, 0.14, -0.16);
    field.fillStyle(bg.horizon).fillRect(0, HORIZON_Y - 1, LOGICAL_W, 2);
    this.wildShadow = this.add.ellipse(WILD_POS.x, WILD_POS.y, 56, 14, bg.shadow, 0.55);
    this.pcShadow = this.add.ellipse(PLAYER_POS.x, PLAYER_POS.y, 56, 14, bg.shadow, 0.55);

    // Battle sprites: the art faces right, so the wild one is mirrored to face the player's
    this.wildSprite = this.add.sprite(WILD_POS.x, WILD_POS.y, "").setFlipX(true);
    setFighter(this, this.wildSprite, wildSpeciesId);
    castShadow(this.wildShadow, this.wildSprite);
    anchor(this.wildSprite);
    this.pcSprite = this.add.sprite(PLAYER_POS.x, PLAYER_POS.y, "");
    this.showActiveFighter();
    playEntrance(this, this.wildSprite, 1);
    playEntrance(this, this.pcSprite, -1);

    // HP panels
    this.buildWildHpPanel();
    this.buildPcHpPanel();

    // Bottom bar
    this.add.rectangle(0, FIELD_H, LOGICAL_W, LOGICAL_H - FIELD_H, BAR_COLOR).setOrigin(0);
    this.add.rectangle(0, FIELD_H, LOGICAL_W, 2, 0x27498f).setOrigin(0);
    attachFpsOverlay(this);

    // Message text
    this.msgText = this.add.text(TEXT.x, TEXT.y, "", {
      fontSize: "12px", color: "#e8eeff", fontFamily: "monospace",
      wordWrap: { width: TEXT.w },
    });

    // Action buttons
    this.btnGfx = this.add.graphics();
    const ACTION_LABELS = ["FIGHT", "PACK", "PARTY", "FLEE"];
    CELLS.forEach(({ x, y, w, h }, i) => {
      this.btnLabels.push(
        this.add.text(x + w / 2, y + h / 2, ACTION_LABELS[i], {
          fontSize: "13px", color: "#e8eeff", fontFamily: "monospace",
        }).setOrigin(0.5),
      );
    });

    // BACK button for touch players (shown only while a grid with a cancel action is up)
    this.backBtn = this.add.rectangle(BACK.x + BACK.w / 2, BACK.y + BACK.h / 2, BACK.w, BACK.h, 0x0d1a3a)
      .setStrokeStyle(1.5, 0x4488ff).setVisible(false);
    this.backLabel = this.add.text(this.backBtn.x, this.backBtn.y, "BACK", {
      fontSize: "13px", color: "#aaccff", fontFamily: "monospace",
    }).setOrigin(0.5).setVisible(false);

    // Generic grid (move / item / party select)
    this.gridGfx = this.add.graphics();
    for (const { x, y, w, h } of CELLS) {
      this.gridLabels.push(
        this.add.text(x + 10, y + 4, "", { fontSize: "12px", color: "#e8eeff", fontFamily: "monospace" }),
      );
      this.gridSubLabels.push(
        this.add.text(x + w - 8, y + h - 5, "", { fontSize: "9px", color: "#aabbcc", fontFamily: "monospace" }).setOrigin(1, 1),
      );
    }
    this.hideGrid();

    // Input
    const KC = Phaser.Input.Keyboard.KeyCodes;
    this.zKey    = this.input.keyboard!.addKey(KC.Z);
    this.xKey    = this.input.keyboard!.addKey(KC.X);
    this.upKey   = this.input.keyboard!.addKey(KC.UP);
    this.downKey = this.input.keyboard!.addKey(KC.DOWN);
    this.leftKey  = this.input.keyboard!.addKey(KC.LEFT);
    this.rightKey = this.input.keyboard!.addKey(KC.RIGHT);
    this.input.on("pointerdown", (p: Phaser.Input.Pointer) => this.handleTap(p));

    // Intro
    this.hideActionButtons();
    this.showMsg(this.boss ? { text: this.boss.intro, sfx: "roar" } : `A wild ${this.wild.name} lunges at you!`, () =>
      this.showMsg(`Forward, ${this.pc.name}!`, () => this.enterMenu()),
    );
  }

  update() {
    followShadow(this.wildShadow, this.wildSprite);
    followShadow(this.pcShadow, this.pcSprite);
    const JD = Phaser.Input.Keyboard.JustDown;
    if (this.msgWaiting) { if (JD(this.zKey)) this.advanceMsg(); return; }
    // Keys only count while their buttons are up, so nothing can be picked during an animation.
    if (this.state === "menu") { if (this.btnGfx.visible) this.handleMenuInput(); }
    else if (this.gridGfx.visible) this.handleGridInput(); // move-select / item-select / party-select(-forced)
  }

  /** Fills the screen's width from [top] to [bottom] in steps from one shade of [color] to another. */
  private fillBands(g: Phaser.GameObjects.Graphics, top: number, bottom: number, color: number, from: number, to: number): void {
    const n = 8, h = (bottom - top) / n;
    for (let i = 0; i < n; i++) {
      const y = Math.round(top + i * h);
      g.fillStyle(shadeColor(color, from + ((to - from) * i) / (n - 1))).fillRect(0, y, LOGICAL_W, Math.round(top + (i + 1) * h) - y);
    }
  }

  /** Shows whoever is fighting on the player's side. */
  private showActiveFighter(): void {
    setFighter(this, this.pcSprite, this.pc.speciesId);
    castShadow(this.pcShadow, this.pcSprite);
    anchor(this.pcSprite);
  }

  // ── Touch input ───────────────────────────────────────────────────────────

  /**
   * Single entry point for taps, routed exactly like update() routes the keyboard:
   * a waiting message advances, otherwise the tap picks a button of the action menu or
   * of the current grid (the cell is highlighted, then confirmed), or hits BACK.
   */
  private handleTap(p: Phaser.Input.Pointer) {
    if (this.msgWaiting) { this.advanceMsg(); return; }
    const pt = this.cameras.main.getWorldPoint(p.x, p.y);
    const cell = this.cellAt(pt.x, pt.y);

    if (this.state === "menu") {
      if (this.btnGfx.visible && cell >= 0) {
        this.cursor = cell;
        this.redrawActionButtons();
        this.confirmMenu();
      }
      return;
    }
    if (!this.gridGfx.visible) return;
    if (this.onGridCancel && this.backBtn.visible && inside(BACK, pt.x, pt.y)) {
      this.onGridCancel();
      return;
    }
    if (cell >= 0) {
      this.cursor = cell;
      this.redrawGrid();
      this.onGridConfirm?.(cell);
    }
  }

  /** Index (0-3) of the 2x2 button cell under scene point (x, y), or -1. */
  private cellAt(x: number, y: number): number {
    return CELLS.findIndex(cell => inside(cell, x, y));
  }

  // ── Message system ────────────────────────────────────────────────────────

  private showMsg(line: Line, onDone?: () => void) {
    const text = typeof line === "string" ? line : line.text;
    if (typeof line !== "string") playSfx(this, line.sfx);
    this.writeText(text, TEXT.w);
    this.msgCallback = onDone ?? null;
    this.msgWaiting = true;
  }

  /** Text next to a choice of buttons, which leave it less room than a message has. */
  private prompt(text: string) {
    this.writeText(text, TEXT.promptW);
  }

  private writeText(text: string, width: number) {
    this.msgText.style.wordWrapWidth = width; // not setWordWrapWidth(), which would first redraw the old text
    this.msgText.setText(text);
  }

  private advanceMsg() {
    this.msgWaiting = false;
    const cb = this.msgCallback;
    this.msgCallback = null;
    cb?.();
  }

  /** Shows a sequence of messages one at a time (e.g. level-up + learned-move lines). */
  private showSequential(msgs: Line[], onDone: () => void) {
    if (!msgs.length) { onDone(); return; }
    const [first, ...rest] = msgs;
    this.showMsg(first, () => this.showSequential(rest, onDone));
  }

  /** Level-up lines (the first one chimes), then gold, then everything else, then quest progress. */
  private rewardLines(levelMsgs: string[], gold: number, spoils: string[], questMsgs: string[]): Line[] {
    return [
      ...levelMsgs.map((text, i): Line => (i === 0 ? { text, sfx: "levelUp" } : text)),
      { text: `Found ${gold} gold!`, sfx: "coin" },
      ...spoils.map((text): Line => ({ text, sfx: "equip" })),
      ...questMsgs.map((text): Line => ({ text, sfx: "quest" })),
    ];
  }

  // ── Menu ──────────────────────────────────────────────────────────────────

  private enterMenu() {
    this.state = "menu";
    this.cursor = 0;
    this.prompt("What will you do?");
    this.showActionButtons();
    this.hideGrid();
  }

  private handleMenuInput() {
    const JD = Phaser.Input.Keyboard.JustDown;
    if (JD(this.leftKey) || JD(this.rightKey)) { this.cursor ^= 1; this.redrawActionButtons(); playSfx(this, "move"); }
    if (JD(this.upKey)   || JD(this.downKey))  { this.cursor ^= 2; this.redrawActionButtons(); playSfx(this, "move"); }
    if (JD(this.zKey)) this.confirmMenu();
  }

  private confirmMenu() {
    playSfx(this, "select");
    switch (this.cursor) {
      case 0: this.enterMoveSelect(); break;
      case 1: this.enterItemSelect(); break;
      case 2: this.enterPartySelect(false); break;
      case 3:
        this.hideActionButtons();
        if (this.boss) { this.showMsg({ text: `There is no escape from the ${this.wild.name}!`, sfx: "denied" }, () => this.enterMenu()); break; }
        if (Math.random() < fleeChance(this.pc.speed, this.wild.speed, this.failedFlees)) {
          this.showMsg({ text: "Got away safely!", sfx: "flee" }, () => this.exitBattle());
        } else {
          this.failedFlees++;
          this.showMsg({ text: "Couldn't get away!", sfx: "denied" }, () => this.spendTurn());
        }
        break;
    }
  }

  // ── Generic grid (move / item / party select) ────────────────────────────

  private showGrid(entries: GridEntry[], onConfirm: (index: number) => void, onCancel: (() => void) | null) {
    this.gridEntries = entries;
    this.onGridConfirm = (i) => { playSfx(this, entries[i]?.enabled ? "select" : "denied"); onConfirm(i); };
    this.onGridCancel = onCancel && (() => { playSfx(this, "back"); onCancel(); });
    this.gridGfx.setVisible(true);
    this.backBtn.setVisible(!!onCancel);
    this.backLabel.setVisible(!!onCancel);
    for (let i = 0; i < 4; i++) {
      const e = entries[i];
      this.gridLabels[i].setText(e?.label ?? "—").setVisible(true);
      this.gridSubLabels[i].setText(e?.sublabel ?? "").setVisible(true);
    }
    this.redrawGrid();
  }

  private hideGrid() {
    this.gridGfx.clear().setVisible(false);
    this.backBtn.setVisible(false);
    this.backLabel.setVisible(false);
    this.gridLabels.forEach(l => l.setVisible(false));
    this.gridSubLabels.forEach(l => l.setVisible(false));
  }

  private redrawGrid() {
    this.gridGfx.clear();
    for (let i = 0; i < 4; i++) {
      const { x, y, w, h } = CELLS[i];
      const sel = i === this.cursor;
      const entry = this.gridEntries[i];
      const enabled = entry?.enabled ?? false;
      drawPanel(this.gridGfx, x, y, w, h, {
        cut: 2, borderWidth: 1.5, shadow: false, fillAlpha: 1,
        fill: sel ? 0x1a3a7a : (enabled ? 0x0d1a3a : 0x0a0a1a),
        border: sel ? 0x5a98ff : (enabled ? 0x233a80 : 0x1a1a28),
      });
      if (entry?.typeColor !== undefined) {
        this.gridGfx.fillStyle(entry.typeColor);
        this.gridGfx.fillRect(x + w - 18, y + 7, 10, 10);
      }
    }
  }

  private handleGridInput() {
    const JD = Phaser.Input.Keyboard.JustDown;
    if (JD(this.leftKey) || JD(this.rightKey)) { this.cursor ^= 1; this.redrawGrid(); playSfx(this, "move"); }
    if (JD(this.upKey)   || JD(this.downKey))  { this.cursor ^= 2; this.redrawGrid(); playSfx(this, "move"); }
    if (JD(this.xKey) && this.onGridCancel) { this.onGridCancel(); return; }
    if (JD(this.zKey)) this.onGridConfirm?.(this.cursor);
  }

  // ── Move select ───────────────────────────────────────────────────────────

  private enterMoveSelect() {
    if (this.pc.moves.every(m => m.pp <= 0)) {
      // Nothing left to pick: a weak attack that needs no PP, so a fight can always be finished.
      this.hideActionButtons();
      this.showMsg(`${this.pc.name} has no PP left!`, () => this.executeTurn(FALLBACK_MOVE));
      return;
    }
    this.state = "move-select";
    this.cursor = 0;
    this.prompt("Choose a move:");
    this.hideActionButtons();
    const entries: GridEntry[] = this.pc.moves.map(slot => {
      const mv = MOVES[slot.moveId];
      return {
        label: mv?.name ?? slot.moveId,
        sublabel: `PP ${slot.pp}/${slot.maxPp}`,
        enabled: slot.pp > 0,
        typeColor: mv ? (TYPE_CHIP[mv.type] ?? 0x888888) : undefined,
      };
    });
    this.showGrid(entries, (i) => this.chooseMove(i), () => this.enterMenu());
  }

  private chooseMove(i: number) {
    const slot = this.pc.moves[i];
    if (!slot || slot.pp === 0) {
      this.showMsg("No PP left for that move!", () => { this.state = "move-select"; });
      return;
    }
    this.hideGrid();
    slot.pp--;
    this.executeTurn(slot.moveId);
  }

  // ── Item select ───────────────────────────────────────────────────────────

  private enterItemSelect() {
    this.state = "item-select";
    this.cursor = 0;
    this.prompt("Use which item?");
    this.hideActionButtons();
    const inv = getInventory(this.game);
    this.itemIds = Object.keys(ITEMS).filter(id => (inv[id] ?? 0) > 0);
    const entries: GridEntry[] = this.itemIds.map(id => ({
      label: ITEMS[id].name,
      sublabel: `x${inv[id]}`,
      enabled: true,
    }));
    this.showGrid(entries, (i) => this.chooseItem(i), () => this.enterMenu());
  }

  private chooseItem(i: number) {
    const id = this.itemIds[i];
    if (!id) return;
    const item = ITEMS[id];

    if (item.kind === "capture") {
      if (this.boss) {
        this.showMsg(`The ${this.wild.name} cannot be tamed!`, () => { this.state = "item-select"; });
        return;
      }
      this.hideGrid();
      this.consumeItem(id);
      this.doBallThrow();
      return;
    }

    // kind === "heal"
    if (this.pc.currentHp >= this.pc.maxHp) {
      this.showMsg(`${this.pc.name} is already at full HP!`, () => { this.state = "item-select"; });
      return;
    }
    this.hideGrid();
    this.consumeItem(id);
    this.pc.currentHp = Math.min(this.pc.maxHp, this.pc.currentHp + (item.healAmount ?? 0));
    this.refreshPcHpPanel();
    this.showMsg({ text: `${this.pc.name} drinks the draught and recovers!`, sfx: "heal" }, () => this.spendTurn());
  }

  private consumeItem(id: string) {
    const inv = getInventory(this.game);
    inv[id] = Math.max(0, (inv[id] ?? 0) - 1);
    setInventory(this.game, inv);
  }

  // ── Party select ──────────────────────────────────────────────────────────

  /** [forced]: true when the active creature just fainted and a switch is mandatory (no cancel). */
  private enterPartySelect(forced: boolean) {
    this.state = forced ? "party-select-forced" : "party-select";
    this.cursor = 0;
    this.prompt(forced ? "Choose your next fighter:" : "Who will fight?");
    this.hideActionButtons();
    const entries: GridEntry[] = this.party.map((c, i) => ({
      label: c.name,
      sublabel: `Lv.${c.level} HP ${c.currentHp}/${c.maxHp}`,
      enabled: c.currentHp > 0 && i !== this.activeIndex,
    }));
    this.showGrid(entries, (i) => this.choosePartyMember(i, forced), forced ? null : () => this.enterMenu());
  }

  private choosePartyMember(i: number, forced: boolean) {
    const target = this.party[i];
    if (!target || target.currentHp <= 0 || i === this.activeIndex) {
      if (!forced) this.showMsg("Can't send in that fighter!", () => { this.state = "party-select"; });
      return;
    }
    this.hideGrid();
    this.activeIndex = i;
    this.pcStages = newStages();
    this.showActiveFighter();
    playSendIn(this, this.pcSprite);
    this.refreshPcHpPanel();
    // Swapping by choice uses up the turn; replacing a fallen fighter doesn't.
    this.showMsg(`Forward, ${this.pc.name}!`, () => (forced ? this.enterMenu() : this.spendTurn()));
  }

  // ── Turn execution ────────────────────────────────────────────────────────

  private executeTurn(moveId: string) {
    const eSlot = pickEnemyMove(this.wild, this.pc, !!this.boss);

    const pPrio = MOVES[moveId]?.priority ?? 0;
    const ePrio = MOVES[eSlot.moveId]?.priority ?? 0;
    const playerFirst = pPrio > ePrio || (pPrio === ePrio && this.pc.speed >= this.wild.speed);

    const doPlayerAction = (next: () => void) =>
      this.takeTurn(this.pc, this.wild, this.wildSprite, moveId, () => {
        this.updateWildHp();
        if (this.wild.currentHp <= 0) { this.onWildFaint(); return; }
        this.checkEnrage(next);
      });

    const doEnemyAction = (next: () => void) => this.enemyAction(eSlot.moveId, next);

    if (playerFirst) doPlayerAction(() => doEnemyAction(() => this.endOfTurn()));
    else              doEnemyAction(() => doPlayerAction(() => this.endOfTurn()));
  }

  private enemyAction(moveId: string, next: () => void) {
    this.takeTurn(this.wild, this.pc, this.pcSprite, moveId, () => {
      this.refreshPcHpPanel();
      if (this.pc.currentHp <= 0) { this.onPcFaint(); return; }
      next();
    });
  }

  /** The player used the turn on something other than a move (item, swap, failed taming): the enemy still acts. */
  private spendTurn() {
    this.enemyAction(pickEnemyMove(this.wild, this.pc, !!this.boss).moveId, () => this.endOfTurn());
  }

  /** Boss phase change: once worn down it flares up and hits harder for the rest of the fight. */
  private checkEnrage(next: () => void) {
    const boss = this.boss;
    if (!boss || this.enraged || this.wild.currentHp > this.wild.maxHp * boss.enrageAt) { next(); return; }
    this.enraged = true;
    this.wild.atk = Math.round(this.wild.atk * boss.enrageMult);
    this.wild.spAtk = Math.round(this.wild.spAtk * boss.enrageMult);
    playBuff(this, this.wildSprite, 0xff3030, () => this.showMsg({ text: boss.enrageMsg, sfx: "roar" }, next));
  }

  /** Applies sleep/freeze/paralysis action-prevention before handing off to doAttack(). */
  private takeTurn(
    attacker: BattleCreature, defender: BattleCreature,
    defSprite: Phaser.GameObjects.Sprite, moveId: string, onDone: () => void,
  ) {
    if (attacker.currentHp <= 0) { onDone(); return; } // fainted earlier this same turn

    if (attacker.status === "sleep") {
      if (Math.random() < 0.33) {
        attacker.status = null;
        this.showMsg(`${attacker.name} woke up!`, () => this.doAttack(attacker, defender, defSprite, moveId, onDone));
      } else {
        this.showMsg(`${attacker.name} is fast asleep.`, onDone);
      }
      return;
    }
    if (attacker.status === "freeze") {
      if (Math.random() < 0.2) {
        attacker.status = null;
        this.showMsg(`${attacker.name} thawed out!`, () => this.doAttack(attacker, defender, defSprite, moveId, onDone));
      } else {
        this.showMsg(`${attacker.name} is frozen solid!`, onDone);
      }
      return;
    }
    if (attacker.status === "paralysis" && Math.random() < 0.25) {
      this.showMsg(`${attacker.name} is fully paralyzed!`, onDone);
      return;
    }
    this.doAttack(attacker, defender, defSprite, moveId, onDone);
  }

  private doAttack(
    attacker: BattleCreature, defender: BattleCreature,
    defSprite: Phaser.GameObjects.Sprite,
    moveId: string, onDone: () => void,
  ) {
    const move = MOVES[moveId];
    if (!move) { onDone(); return; }

    const atkSprite = defSprite === this.wildSprite ? this.pcSprite : this.wildSprite;
    const dir: -1 | 1 = defSprite === this.wildSprite ? 1 : -1; // direction from attacker toward defender
    const color = TYPE_CHIP[move.type] ?? 0xffffff;

    this.showMsg(`${attacker.name} used ${move.name}!`, () => {
      if (move.category === "status") {
        playBuff(this, atkSprite, color, () => this.resolveStatusMove(move, attacker, defender, onDone));
        return;
      }
      if (!rollHit(move, this.stagesOf(attacker))) {
        this.showMsg({ text: `${attacker.name}'s attack missed!`, sfx: "miss" }, onDone);
        return;
      }
      const res = calcDamage(attacker, defender, moveId, this.stagesOf(attacker), this.stagesOf(defender));
      defender.currentHp = Math.max(0, defender.currentHp - res.damage);
      const hitSfx: SfxName = res.isCrit || res.effectiveness >= 2 ? "hitStrong" : res.effectiveness <= 0.5 ? "hitWeak" : "hit";
      const style = move.category === "physical" && !shootsFromAfar(attacker.speciesId) ? "melee" : "cast";
      // The hit animation is kicked off at impact; the turn continues once both
      // the attacker has settled and the defender's recoil has finished.
      let pending = 2;
      const join = () => {
        if (--pending > 0) return;
        if (res.isCrit) this.showMsg("A critical hit!", () => this.showEffMsg(res.effectiveness, onDone));
        else            this.showEffMsg(res.effectiveness, onDone);
      };
      playAttack(this, atkSprite, { dir, style, color, target: defSprite }, () => {
        playSfx(this, hitSfx);
        playHit(this, defSprite, dir, join);
      }, join);
    });
  }

  private stagesOf(creature: BattleCreature): Stages {
    return creature === this.wild ? this.wildStages : this.pcStages;
  }

  private resolveStatusMove(move: MoveDef, attacker: BattleCreature, defender: BattleCreature, onDone: () => void) {
    const cond = CONDITION_MOVES[move.id];
    const stage = STAGE_MOVES[move.id];
    if (!cond && !stage) { this.showMsg("But nothing happened!", onDone); return; }
    if (cond && defender.status) { this.showMsg("But it failed!", onDone); return; }
    if (stage?.target !== "self" && !rollHit(move, this.stagesOf(attacker))) { this.showMsg({ text: "But it missed!", sfx: "miss" }, onDone); return; }
    if (cond) {
      defender.status = cond;
      this.showMsg({ text: STATUS_APPLIED_MSG[cond](defender.name), sfx: "debuff" }, onDone);
    } else if (stage) {
      const target = stage.target === "self" ? attacker : defender;
      playSfx(this, stage.target === "self" ? "buff" : "debuff");
      this.showSequential(applyStageEffect(target.name, this.stagesOf(target), stage), onDone);
    }
  }

  private showEffMsg(eff: number, onDone: () => void) {
    if (eff === 0)       this.showMsg("It had no effect!", onDone);
    else if (eff >= 2)   this.showMsg("It's super effective!", onDone);
    else if (eff <= 0.5) this.showMsg("It's not very effective...", onDone);
    else                 onDone();
  }

  // ── End of turn (burn/poison ticks) ──────────────────────────────────────

  private endOfTurn() {
    this.applyResidualStatus(this.pc, true, () => {
      if (this.pc.currentHp <= 0) { this.onPcFaint(); return; }
      this.applyResidualStatus(this.wild, false, () => {
        if (this.wild.currentHp <= 0) { this.onWildFaint(); return; }
        this.enterMenu();
      });
    });
  }

  private applyResidualStatus(creature: BattleCreature, isPc: boolean, onDone: () => void) {
    if (creature.currentHp <= 0 || (creature.status !== "burn" && creature.status !== "poison")) {
      onDone();
      return;
    }
    const dmg = Math.max(1, Math.floor(creature.maxHp / 16));
    creature.currentHp = Math.max(0, creature.currentHp - dmg);
    if (isPc) this.refreshPcHpPanel(); else this.updateWildHp();
    const verb = creature.status === "burn" ? "hurt by its burn" : "hurt by poison";
    this.showMsg({ text: `${creature.name} is ${verb}!`, sfx: "hitWeak" }, onDone);
  }

  // ── Fainting ──────────────────────────────────────────────────────────────

  private onPcFaint() {
    playFaint(this, this.pcSprite, () => {
      this.showMsg(`${this.pc.name} is knocked out!`, () => {
        const hasReserve = this.party.some((c, i) => i !== this.activeIndex && c.currentHp > 0);
        if (hasReserve) { this.enterPartySelect(true); return; }
        playMusic(this, null);
        this.showMsg({ text: "Your party has fallen!", sfx: "defeat" }, () => {
          const lost = blackout(this.game);
          this.showMsg(
            lost > 0 ? `You come to, healed but ${lost} gold poorer.` : "You come to, healed and ready to try again.",
            () => this.exitBattle(),
          );
        });
      });
    });
  }

  private partyCanUse(gearId: string): boolean {
    const def = EQUIPMENT[gearId];
    return !!def && this.party.some(c => canEquip(classOf(c.speciesId), def));
  }

  private onBossFaint(boss: BossDef) {
    playMusic(this, null);
    playFaint(this, this.wildSprite, () => {
      this.showMsg({ text: boss.defeatMsg, sfx: "bossVictory" }, () => {
        const levelMsgs = gainExp(this.pc, boss.rewardExp);
        this.refreshPcHpPanel();
        addGold(this.game, boss.rewardGold);
        // Prefer a piece someone in the party can actually use.
        const usable = boss.rewardGear.filter(id => this.partyCanUse(id));
        const pool = usable.length ? usable : boss.rewardGear;
        const gear = pool[Math.floor(Math.random() * pool.length)];
        addToInventory(this.game, gear);
        const extras = boss.rewardExtra ?? [];
        for (const id of extras) addToInventory(this.game, id);
        setFlag(this.game, bossFlag(boss.id));
        const questMsgs = recordBoss(this.game, boss.id);
        this.showMsg(`${this.pc.name} gained ${boss.rewardExp} Exp!`, () =>
          this.showSequential(
            this.rewardLines(levelMsgs, boss.rewardGold, [gear, ...extras].map(id => `Obtained ${EQUIPMENT[id].name}!`), questMsgs),
            () => this.exitBattle(),
          ));
      });
    });
  }

  private onWildFaint() {
    if (this.boss) { this.onBossFaint(this.boss); return; }
    playMusic(this, null);
    playFaint(this, this.wildSprite, () => {
      this.showMsg({ text: `The wild ${this.wild.name} is defeated!`, sfx: "victory" }, () => {
        const sp = SPECIES[this.wild.speciesId];
        const expGain = Math.max(1, Math.floor(sp.baseExp * this.wild.level / 7));
        const levelMsgs = gainExp(this.pc, expGain);
        this.refreshPcHpPanel();

        // Spoils: gold always, gear sometimes.
        const gold = goldReward(this.wild.level);
        addGold(this.game, gold);
        const spoils: string[] = [];
        const drop = rollGearDrop(this.wild.level, def => this.party.some(c => canEquip(classOf(c.speciesId), def)));
        if (drop) {
          addToInventory(this.game, drop);
          spoils.push(`The ${this.wild.name} dropped ${EQUIPMENT[drop].name}!`);
        }

        const questMsgs = recordDefeat(this.game, this.wild.speciesId);

        this.showMsg(`${this.pc.name} gained ${expGain} Exp!`, () =>
          this.showSequential(this.rewardLines(levelMsgs, gold, spoils, questMsgs), () => this.exitBattle()));
      });
    });
  }

  // ── Taming Charm ───────────────────────────────────────────────────────────

  private doBallThrow() {
    this.hideActionButtons();
    const { currentHp: hp, maxHp, catchRate } = this.wild;
    const caught = Math.random() * 255 < (3 * maxHp - 2 * hp) / (3 * maxHp) * catchRate;
    const shakes = caught ? 3 : Math.floor(Math.random() * 3);

    // The monster shrinks into the charm, which then wobbles once per shake.
    const charm = this.add.rectangle(WILD_POS.x, WILD_POS.y - 22, 16, 16, 0xe0b030)
      .setStrokeStyle(2, 0x7a5a10).setVisible(false);
    playTamed(this, this.wildSprite, () => charm.setVisible(true));

    const doShakes = (n: number, cb: () => void) => {
      if (n <= 0) { cb(); return; }
      playWobble(this, charm);
      this.showMsg("… *shake* …", () => doShakes(n - 1, cb));
    };

    this.showMsg("You threw a Taming Charm!", () =>
      doShakes(shakes, () => {
        if (!caught) {
          charm.destroy();
          playSendIn(this, this.wildSprite);
          this.showMsg({ text: `${this.wild.name} broke free of the charm!`, sfx: "brokeFree" }, () => this.spendTurn());
          return;
        }
        playMusic(this, null);
        this.tweens.add({ targets: charm, y: charm.y - 18, alpha: 0, duration: 450 });
        const full = this.party.length >= MAX_PARTY_SIZE;
        if (!full) this.party.push(this.wild);
        const questMsgs = recordTame(this.game, this.wild.speciesId);
        this.showMsg({ text: `${this.wild.name} was tamed!`, sfx: "tamed" }, () =>
          this.showSequential(questMsgs, () => (full ? this.enterReleaseSelect() : this.exitBattle())));
      }),
    );
  }

  // ── Releasing a monster (party full after taming) ─────────────────────────

  /** Offers everyone but the hero, with the new monster last: always exactly the grid's four cells. */
  private enterReleaseSelect(cursor = MAX_PARTY_SIZE - 1) {
    const hero = Math.max(0, this.party.findIndex(c => classOf(c.speciesId) !== "beast"));
    const choices = [...this.party.filter((_, i) => i !== hero), this.wild];
    this.state = "release-select";
    this.cursor = cursor;
    this.prompt("Your party is full. Who will you release?");
    this.showGrid(choices.map(c => ({
      label: c.name,
      sublabel: c === this.wild ? `Lv.${c.level} (new)` : `Lv.${c.level} HP ${c.currentHp}/${c.maxHp}`,
      enabled: true,
    })), (i) => this.confirmRelease(choices[i], i), null);
  }

  private confirmRelease(leaving: BattleCreature, cell: number) {
    const goBack = () => this.enterReleaseSelect(cell);
    // GO BACK takes the cell that was just tapped, so a double tap can't release anyone.
    const releaseCell = cell ^ 1;
    const entries: GridEntry[] = [];
    entries[cell] = { label: "GO BACK", sublabel: "", enabled: true };
    entries[releaseCell] = { label: "RELEASE", sublabel: "", enabled: true };
    this.cursor = cell;
    this.prompt(`Release ${leaving.name} (Lv.${leaving.level})? It won't come back.`);
    this.showGrid(entries, (i) => {
      if (i === cell) goBack();
      else if (i === releaseCell) this.release(leaving);
    }, goBack);
  }

  private release(leaving: BattleCreature) {
    this.hideGrid();
    const lines: Line[] = [`${leaving.name} returns to the wild.`];
    if (leaving !== this.wild) {
      const gear = reclaimGear(this.game, leaving).map(id => EQUIPMENT[id]?.name ?? id);
      if (gear.length) lines.push(`You put its ${gear.join(" and ")} back in your pack.`);
      this.party = [...this.party.filter(c => c !== leaving), this.wild];
      lines.push(`${this.wild.name} joined your party!`);
    }
    this.showSequential(lines, () => this.exitBattle());
  }

  // ── HP updates ────────────────────────────────────────────────────────────

  private updateWildHp() {
    const frac = Math.max(0, this.wild.currentHp / this.wild.maxHp);
    drawHpBar(this.wildHpFill, WILD_HP.barX, WILD_HP.barY, WILD_HP.barW, HP_BAR_H, frac, this.hpColor(frac));
  }

  private updatePcHp() {
    const frac = Math.max(0, this.pc.currentHp / this.pc.maxHp);
    drawHpBar(this.pcHpFill, PLAYER_HP.barX, PLAYER_HP.barY, PLAYER_HP.barW, HP_BAR_H, frac, this.hpColor(frac));
    this.pcHpText.setText(`${this.pc.currentHp}/${this.pc.maxHp}`);
  }

  /** Refreshes the whole PC panel (name/level/HP) - needed after a party switch, not just damage. */
  private refreshPcHpPanel() {
    this.pcNameText.setText(this.pc.name);
    this.pcLevelText.setText(`Lv.${this.pc.level}`);
    this.updatePcHp();
  }

  private hpColor(f: number): number {
    return f > 0.5 ? 0x44dd44 : f > 0.2 ? 0xdddd44 : 0xdd4444;
  }

  // ── HP panels ─────────────────────────────────────────────────────────────

  /** Frame, name, level and "HP" of a panel; the bar is drawn on top by updateWildHp/updatePcHp. */
  private buildHpPanel(p: typeof PLAYER_HP, name: string, level: number) {
    drawPanel(this.add.graphics(), p.x, p.y, p.w, p.h, { cut: 2, fill: 0x0d1a2e, fillAlpha: 0.9, border: 0x27498f });
    const label = (x: number, y: number, text: string, color: string, size = "10px") =>
      this.add.text(x, y, text, { fontSize: size, color, fontFamily: "monospace" });
    label(p.x + 9, p.barY + HP_BAR_H / 2, "HP", "#ffdd44", "9px").setOrigin(0, 0.5);
    return {
      name: label(p.x + 9, p.y + 5, name, "#e8eeff", "12px"),
      level: label(p.x + p.w - 9, p.y + 8, `Lv.${level}`, "#aaccff").setOrigin(1, 0),
      fill: this.add.graphics(),
    };
  }

  private buildWildHpPanel() {
    this.wildHpFill = this.buildHpPanel(WILD_HP, this.wild.name, this.wild.level).fill;
    this.updateWildHp();
  }

  private buildPcHpPanel() {
    const p = PLAYER_HP;
    const { name, level, fill } = this.buildHpPanel(p, this.pc.name, this.pc.level);
    this.pcNameText = name;
    this.pcLevelText = level;
    this.pcHpFill = fill;
    this.pcHpText = this.add.text(p.x + p.w - 9, p.barY + HP_BAR_H / 2, "", {
      fontSize: "9px", color: "#99bbdd", fontFamily: "monospace" }).setOrigin(1, 0.5);
    this.updatePcHp(); // fighters can enter a battle already hurt
  }

  // ── Action button rendering ───────────────────────────────────────────────

  private showActionButtons() {
    this.btnGfx.setVisible(true);
    this.btnLabels.forEach(l => l.setVisible(true));
    this.redrawActionButtons();
  }

  private hideActionButtons() {
    this.btnGfx.clear().setVisible(false);
    this.btnLabels.forEach(l => l.setVisible(false));
  }

  private redrawActionButtons() {
    this.btnGfx.clear();
    for (let i = 0; i < 4; i++) {
      const { x, y, w, h } = CELLS[i];
      const sel = i === this.cursor;
      drawPanel(this.btnGfx, x, y, w, h, {
        cut: 2, borderWidth: 1.5, shadow: false, fillAlpha: 1,
        fill: sel ? 0x1a3a7a : 0x0d1a3a, border: sel ? 0x5a98ff : 0x233a80,
      });
    }
  }

  // ── Exit ──────────────────────────────────────────────────────────────────

  private exitBattle() {
    setParty(this.game, this.party);
    const world = this.scene.get("WorldScene") as WorldScene;
    autosave(this.game, world.getSaveState());
    this.scene.resume("WorldScene");
    this.scene.resume("UIScene");
    this.scene.stop();
  }

  /**
   * Phaser reuses this same Scene *instance* across scene.stop()/scene.launch()
   * cycles (only create() re-runs each battle, not class field initializers),
   * so without this, every array field create() populates via .push() (gridLabels,
   * gridSubLabels, btnLabels) would keep accumulating the previous battle's
   * already-destroyed GameObjects underneath the new ones - and since showGrid()
   * always indexes [0..3], it would read those *stale* entries first, crashing
   * (Phaser's Text/Frame internals throw on a destroyed texture) the moment any
   * grid is shown in the second battle of a session. Clearing the whole display
   * list on shutdown (Phaser's own SHUTDOWN scene event, wired up in create() -
   * a same-named method alone is NOT auto-invoked the way init/preload/create/
   * update are) destroys every GameObject create() made - including ones no
   * field ever tracked, like the background shapes and HP-panel graphics - so
   * each battle starts clean.
   */
  private handleShutdown() {
    this.children.removeAll(true);
    this.btnLabels = [];
    this.gridLabels = [];
    this.gridSubLabels = [];
  }
}

// ── Type colour chips (small pip indicator on move buttons) ───────────────────
const TYPE_CHIP: Record<string, number> = {
  normal:   0xa8a878, fire:     0xf08030, water:    0x6890f0, electric: 0xf8d030,
  grass:    0x78c850, ice:      0x98d8d8, fighting: 0xc03028, poison:   0xa040a0,
  ground:   0xe0c068, flying:   0xa890f0, psychic:  0xf85888, bug:      0xa8b820,
  rock:     0xb8a038, ghost:    0x705898, dragon:   0x7038f8, dark:     0x705848,
  steel:    0xb8b8d0, fairy:    0xee99ac,
};
