import Phaser from "phaser";
import { type Direction } from "@/types";
import { TILE_SIZE, ANIM_BASE, MS_PER_GAME_MINUTE, TILE_GRASS, TILE_PATH, TILE_TALLGRASS, TILE_CAVE_FLOOR } from "@/constants";
import {
  ENCOUNTER_RATE_MULT, FORCE_SPECIES, applyScreenScale, CANVAS_W, CANVAS_H, WORLD_K, WORLD_SPRITE_SCALE, WORLD_VIEW_W, WORLD_VIEW_H,
} from "@/config";
import { ZONES, npcClaims, type ZoneDef, type NpcDef } from "@/data/zones";
import type { BattleInitData } from "@/scenes/BattleScene";
import { SCRIPTS } from "@/data/scripts";
import { playSfx } from "@/audio/sound";
import { playMusic } from "@/audio/music";
import { createGroundImages } from "@/gfx/groundArt";
import { ensureCharacterSheet } from "@/gfx/characterSheets";
import { UI_FONT } from "@/gfx/crispText";
import { fitSpriteScale } from "@/gfx/spriteScale";
import { CHAR_ANCHOR_Y } from "@/gfx/pixelart/characters";
import { BOSSES, bossFlag } from "@/data/bosses";
import { hasFlag } from "@/systems/playerState";
import { getTouchState, type TouchState } from "@/systems/touchInput";
import { autosave, type WorldSaveState } from "@/systems/saveLoad";
import {
  acceptQuest, markerFor, pickNpcQuest, progressText, recordVisit, turnInQuest,
} from "@/systems/quests";

const MOVE_DURATION = 150;

/** Tiles of scenery shown past a zone's edges, so the player is never under the touch controls there. */
const EDGE_TILES = 3;
/** Scenery needed on each side of [tiles] tiles for a view of [viewPx] to never run past it. */
const edgePad = (tiles: number, viewPx: number) => Math.max(EDGE_TILES, Math.ceil((viewPx / TILE_SIZE - tiles) / 2));

/** Characters are taller than a tile, so whoever stands further down the map is drawn in front (between 1 and 2). */
const rowDepth = (tileY: number) => 1 + tileY / 1000;

function pickByWeight<T extends { weight: number }>(pool: T[]): T {
  const total = pool.reduce((s, e) => s + e.weight, 0);
  let r = Math.random() * total;
  for (const entry of pool) { r -= entry.weight; if (r <= 0) return entry; }
  return pool[pool.length - 1];
}

const DIR_DELTA: Record<Direction, { dx: number; dy: number }> = {
  up:    { dx:  0, dy: -1 },
  down:  { dx:  0, dy:  1 },
  left:  { dx: -1, dy:  0 },
  right: { dx:  1, dy:  0 },
};

// ── Day/night overlay keyframes ───────────────────────────────────────────────
// Each entry describes the tinted overlay at a given hour.
// alpha=0 = invisible (full day); r/g/b = tint colour when visible.
interface OverlayKey { hour: number; alpha: number; r: number; g: number; b: number }
const OVERLAY: OverlayKey[] = [
  { hour:  0, alpha: 0.55, r:  0, g:  5, b: 45 }, // midnight
  { hour:  5, alpha: 0.38, r:  0, g: 10, b: 50 }, // pre-dawn
  { hour:  6, alpha: 0.18, r: 60, g: 10, b: 60 }, // sunrise purple
  { hour:  7, alpha: 0.08, r: 80, g: 30, b:  0 }, // morning amber
  { hour:  8, alpha: 0.00, r:  0, g:  0, b:  0 }, // full day
  { hour: 17, alpha: 0.00, r:  0, g:  0, b:  0 }, // late afternoon
  { hour: 18, alpha: 0.08, r: 80, g: 30, b:  0 }, // sunset amber
  { hour: 20, alpha: 0.25, r: 40, g:  0, b: 40 }, // dusk purple
  { hour: 21, alpha: 0.45, r:  0, g:  5, b: 50 }, // evening
  { hour: 24, alpha: 0.55, r:  0, g:  5, b: 45 }, // midnight (wraps to 0)
];

export class WorldScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Sprite;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: Record<Direction, Phaser.Input.Keyboard.Key>;
  private actionKey!: Phaser.Input.Keyboard.Key;
  private menuKeys: Phaser.Input.Keyboard.Key[] = [];
  private forcedCount = 0; // round-robin index for VITE_FORCE_SPECIES
  private pendingMenu: "shop" | "inn" | null = null;
  private pendingShop = "village";
  private questMarkers: Phaser.GameObjects.Text[] = [];
  private pendingBoss: string | null = null;
  private touch!: TouchState;

  private tilemap!: Phaser.Tilemaps.Tilemap;
  private groundLayer!: Phaser.Tilemaps.TilemapLayer;
  private groundImages: Phaser.GameObjects.Image[] = [];
  private activeNpcs: Phaser.GameObjects.Sprite[] = [];
  private currentZone!: ZoneDef;
  private dayNightOverlay!: Phaser.GameObjects.Rectangle;

  // Grid position (tile coords)
  private tileX = 0;
  private tileY = 0;

  direction: Direction = "down";
  isMoving = false;
  private dialogueLocked = false;
  private requireZRelease = false; // Z must be released before interaction re-arms

  // Day/night clock
  private gameHour = 8; // start at 8am (clear day)
  private clockAccMs = 0;

  constructor() {
    super({ key: "WorldScene" });
  }

  create() {
    const resume = this.game.registry.get("resumeState") as WorldSaveState | undefined;
    this.game.registry.remove("resumeState"); // one-shot: consumed here, never reapplied

    const startZone = ZONES[resume?.zoneId ?? "overworld"];
    this.tileX = resume?.tileX ?? startZone.defaultSpawnX;
    this.tileY = resume?.tileY ?? startZone.defaultSpawnY;
    this.direction = resume?.direction ?? "down";

    // ── Player ──────────────────────────────────────────────────────────────
    ensureCharacterSheet(this, "player");
    this.player = this.add.sprite(
      this.tileX * TILE_SIZE + TILE_SIZE / 2,
      this.tileY * TILE_SIZE + TILE_SIZE / 2,
      "player",
      0,
    ).setDepth(rowDepth(this.tileY)).setScale(WORLD_SPRITE_SCALE).setOrigin(0.5, CHAR_ANCHOR_Y);

    // ── Zone (tilemap + NPCs) ────────────────────────────────────────────────
    this.setupZone(startZone);
    this.refreshQuestMarkers();

    // ── Camera ──────────────────────────────────────────────────────────────
    // Default (centre) origin: startFollow / setBounds assume it. Zoom is about the screen centre.
    applyScreenScale(this, false, WORLD_K);
    this.cameras.main.startFollow(this.player, true);
    this.cameras.main.setDeadzone(TILE_SIZE / 2, TILE_SIZE / 2);

    // ── Input ────────────────────────────────────────────────────────────────
    this.cursors = this.input.keyboard!.createCursorKeys();
    this.wasd = {
      up:    this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      down:  this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      left:  this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      right: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };
    this.actionKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.Z);
    this.menuKeys = [Phaser.Input.Keyboard.KeyCodes.X, Phaser.Input.Keyboard.KeyCodes.M, Phaser.Input.Keyboard.KeyCodes.ESC]
      .map(code => this.input.keyboard!.addKey(code));
    this.touch = getTouchState(this.game);

    // ── Animations ───────────────────────────────────────────────────────────
    this.registerAnimations();
    this.player.play(`idle-${this.direction}`);

    // ── Day/night overlay (fixed to screen, depth above world but below UI) ──
    // Zoom is about the canvas centre, so a scrollFactor-0 object centred on the canvas centre
    // stays put and covers the whole screen.
    this.dayNightOverlay = this.add
      .rectangle(CANVAS_W / 2, CANVAS_H / 2, CANVAS_W, CANVAS_H, 0x000033, 0)
      .setScrollFactor(0)
      .setDepth(10);

    // ── Global events ────────────────────────────────────────────────────────
    this.game.events.on("dialogue:done", () => {
      this.dialogueLocked = false;
      this.requireZRelease = true; // won't re-arm until player releases Z
      this.refreshQuestMarkers();
      if (this.pendingBoss) { const id = this.pendingBoss; this.pendingBoss = null; this.startBossBattle(id); return; }
      if (this.pendingMenu) { const mode = this.pendingMenu; this.pendingMenu = null; this.openMenu(mode, this.pendingShop); }
    }, this);
    // Returning from the menu: don't let the Z/X that closed it trigger an interaction.
    this.events.on(Phaser.Scenes.Events.RESUME, () => { playMusic(this, this.currentZone.music); this.requireZRelease = true; this.refreshQuestMarkers(); this.refreshBosses(); });

    this.scene.launch("UIScene");

    autosave(this.game, this.getSaveState()); // covers "quit before taking a single step"
  }

  /** Current position/zone, for the save system (and BattleScene's exit save). */
  getSaveState(): WorldSaveState {
    return { zoneId: this.currentZone.id, tileX: this.tileX, tileY: this.tileY, direction: this.direction };
  }

  update(_time: number, delta: number) {
    this.updateDayNight(delta);

    if (this.dialogueLocked) return;

    if (this.requireZRelease) {
      if (!this.actionKey.isDown) this.requireZRelease = false;
    }

    const touchInteract = this.touch.actionPressed;
    this.touch.actionPressed = false; // one-shot: consume regardless of whether we act on it
    const touchMenu = this.touch.menuPressed;
    this.touch.menuPressed = false;

    if (!this.isMoving && (touchMenu || this.menuKeys.some(k => Phaser.Input.Keyboard.JustDown(k)))) {
      this.openMenu("pause");
      return;
    }

    if (!this.requireZRelease && !this.isMoving
        && (Phaser.Input.Keyboard.JustDown(this.actionKey) || touchInteract)) {
      this.tryInteract();
      return;
    }

    if (!this.isMoving) {
      const dir = this.readInput();
      if (dir) this.tryStep(dir);
    }
  }

  // ── Zone management ───────────────────────────────────────────────────────

  private setupZone(zone: ZoneDef): void {
    this.currentZone = zone;
    playMusic(this, zone.music);

    // Tear down previous zone
    if (this.tilemap) this.tilemap.destroy();
    for (const img of this.groundImages) img.destroy();
    this.groundImages = [];
    for (const npc of this.activeNpcs) npc.destroy();
    this.activeNpcs = [];
    for (const m of this.questMarkers) m.destroy();
    this.questMarkers = [];

    // Build tilemap from data array
    this.tilemap = this.make.tilemap({
      data: zone.mapData,
      tileWidth: TILE_SIZE,
      tileHeight: TILE_SIZE,
    });
    const tileset = this.tilemap.addTilesetImage("tileset");
    if (!tileset) throw new Error("Tileset not found");
    this.groundLayer = this.tilemap.createLayer(0, tileset, 0, 0)!;
    // The tilemap stays as the logic layer (walkability, encounters via getTileAt) but the ground
    // is drawn from the painted images instead (gfx/groundArt.ts).
    this.groundLayer.setVisible(false);
    const padX = edgePad(zone.cols, WORLD_VIEW_W), padY = edgePad(zone.rows, WORLD_VIEW_H);
    this.groundImages = createGroundImages(this, zone.id, zone.mapData, padX, padY);

    // Camera bounds: a little past the zone's edges, or centred on a zone smaller than the view
    const zoneW = this.tilemap.widthInPixels, zoneH = this.tilemap.heightInPixels;
    const boundsW = Math.max(WORLD_VIEW_W, zoneW + EDGE_TILES * 2 * TILE_SIZE);
    const boundsH = Math.max(WORLD_VIEW_H, zoneH + EDGE_TILES * 2 * TILE_SIZE);
    this.cameras.main.setBounds((zoneW - boundsW) / 2, (zoneH - boundsH) / 2, boundsW, boundsH);

    // Spawn NPCs
    for (const def of zone.npcs) {
      this.activeNpcs.push(this.spawnNpc(def));
    }
  }

  private transitionToZone(targetId: string, spawnX: number, spawnY: number): void {
    this.isMoving = true; // block input during transition
    playSfx(this, "door");
    this.cameras.main.fadeOut(200, 0, 0, 0);
    this.cameras.main.once("camerafadeoutcomplete", () => {
      this.setupZone(ZONES[targetId]);
      this.refreshQuestMarkers();
      this.tileX = spawnX;
      this.tileY = spawnY;
      this.player.setPosition(
        this.tileX * TILE_SIZE + TILE_SIZE / 2,
        this.tileY * TILE_SIZE + TILE_SIZE / 2,
      );
      this.player.setDepth(rowDepth(this.tileY));
      this.player.play(`idle-${this.direction}`, true);
      this.cameras.main.fadeIn(200, 0, 0, 0);
      this.cameras.main.once("camerafadeincomplete", () => {
        this.isMoving = false;
        autosave(this.game, this.getSaveState());
        const visitMsgs = recordVisit(this.game, targetId);
        if (visitMsgs.length) { this.showDialogue(visitMsgs); this.refreshQuestMarkers(); }
      });
    });
  }

  // ── NPC ───────────────────────────────────────────────────────────────────

  /** A boss NPC disappears once its fight has been won. */
  private isNpcActive(def: NpcDef): boolean {
    return !def.boss || !hasFlag(this.game, bossFlag(def.boss));
  }

  private refreshBosses(): void {
    this.currentZone.npcs.forEach((def, i) => {
      if (def.boss) this.activeNpcs[i]?.setVisible(this.isNpcActive(def));
    });
  }

  private startBossBattle(bossId: string): void {
    const initData: BattleInitData = {
      wildSpeciesId: BOSSES[bossId].speciesId,
      wildLevel: BOSSES[bossId].level,
      zoneId: this.currentZone.id,
      bossId,
    };
    this.scene.pause("UIScene");
    this.scene.launch("BattleScene", initData);
    this.scene.pause();
  }

  private spawnNpc(def: NpcDef): Phaser.GameObjects.Sprite {
    if (def.boss) {
      // Bosses reuse their battle art, scaled down to a 2-tile-tall presence in the world.
      const bossKey = `creature-front-${BOSSES[def.boss].speciesId}`;
      const boss = this.add.sprite(
        def.tileX * TILE_SIZE + TILE_SIZE / 2,
        def.tileY * TILE_SIZE + TILE_SIZE,
        bossKey,
      ).setScale(fitSpriteScale(this, bossKey, 34)).setOrigin(0.5, 0.9).setDepth(rowDepth(def.tileY));
      boss.setVisible(this.isNpcActive(def));
      return boss;
    }
    ensureCharacterSheet(this, `npc-${def.id}`);
    const spr = this.add.sprite(
      def.tileX * TILE_SIZE + TILE_SIZE / 2,
      def.tileY * TILE_SIZE + TILE_SIZE / 2,
      `npc-${def.id}`,
      ANIM_BASE[def.facing],
    ).setDepth(rowDepth(def.tileY)).setScale(WORLD_SPRITE_SCALE).setOrigin(0.5, CHAR_ANCHOR_Y);
    // Subtle idle bob, desynced per NPC so a town doesn't move in lockstep.
    const bob = this.tweens.add({
      targets: spr, y: spr.y - 1, duration: 650, delay: Math.random() * 700,
      yoyo: true, repeat: -1, ease: "Sine.easeInOut",
    });
    spr.once("destroy", () => bob.stop());
    return spr;
  }

  // ── Movement ──────────────────────────────────────────────────────────────

  private readInput(): Direction | null {
    if (this.cursors.up.isDown    || this.wasd.up.isDown    || this.touch.up)    return "up";
    if (this.cursors.down.isDown  || this.wasd.down.isDown  || this.touch.down)  return "down";
    if (this.cursors.left.isDown  || this.wasd.left.isDown  || this.touch.left)  return "left";
    if (this.cursors.right.isDown || this.wasd.right.isDown || this.touch.right) return "right";
    return null;
  }

  private isWalkable(tx: number, ty: number): boolean {
    const tile = this.groundLayer.getTileAt(tx, ty);
    if (!tile) return false;
    // NPCs are solid, including the space their picture takes up; a boss stops blocking once defeated.
    // Someone already inside that space (an older save) may walk out, but never onto the NPC itself.
    const blocked = this.currentZone.npcs.some(n => this.isNpcActive(n) && npcClaims(n, tx, ty)
      && (!npcClaims(n, this.tileX, this.tileY) || (n.tileX === tx && n.tileY === ty)));
    if (blocked) return false;
    return tile.index === TILE_GRASS || tile.index === TILE_PATH
        || tile.index === TILE_TALLGRASS || tile.index === TILE_CAVE_FLOOR;
  }

  private tryStep(dir: Direction): void {
    this.direction = dir;
    this.player.play(`idle-${dir}`, true);

    const { dx, dy } = DIR_DELTA[dir];
    const nx = this.tileX + dx;
    const ny = this.tileY + dy;

    if (!this.isWalkable(nx, ny)) return;

    this.tileX = nx;
    this.tileY = ny;
    this.isMoving = true;
    this.player.setDepth(rowDepth(this.tileY));
    this.player.play(`walk-${dir}`, true);

    this.tweens.add({
      targets: this.player,
      x: this.tileX * TILE_SIZE + TILE_SIZE / 2,
      y: this.tileY * TILE_SIZE + TILE_SIZE / 2,
      duration: MOVE_DURATION,
      ease: "Linear",
      onComplete: () => {
        this.isMoving = false;
        this.player.play(`idle-${this.direction}`, true);
        this.checkTransition();
        this.checkEncounter();
        autosave(this.game, this.getSaveState());
      },
    });
  }

  // ── Interaction ───────────────────────────────────────────────────────────

  private tryInteract(): void {
    const { dx, dy } = DIR_DELTA[this.direction];
    const tx = this.tileX + dx;
    const ty = this.tileY + dy;

    const sign = this.currentZone.signs.find(s => s.tileX === tx && s.tileY === ty);

    // Check NPCs: the one on the tile ahead, or else one whose space starts there (see npcClaims)
    const active = this.currentZone.npcs.filter(n => this.isNpcActive(n));
    const npc = active.find(n => n.tileX === tx && n.tileY === ty)
      ?? (sign ? undefined : active.find(n => npcClaims(n, tx, ty)));
    if (npc?.boss) {
      this.pendingBoss = npc.boss;
      this.showDialogue(SCRIPTS[npc.scriptId] ?? [`[Missing script: ${npc.scriptId}]`], npc.name);
      return;
    }
    if (npc) {
      // Shops and inns open after the dialogue - including when the NPC also has a quest to talk about.
      if (npc.shop) { this.pendingMenu = "shop"; this.pendingShop = npc.shop; }
      if (npc.inn) this.pendingMenu = "inn";
      const quest = pickNpcQuest(this.game, npc.questIds);
      if (quest) {
        const { kind, def } = quest;
        let pages: string[];
        if (kind === "offer") {
          acceptQuest(this.game, def.id);
          playSfx(this, "quest");
          pages = [...def.offer, `New quest: ${def.title}\n${def.summary}`];
        } else if (kind === "ready") {
          pages = [...def.ready, turnInQuest(this.game, def.id)];
          playSfx(this, "questDone");
        } else {
          pages = [...def.active, `${def.title}\n${progressText(this.game, def)}`];
        }
        this.showDialogue(pages, npc.name);
        return;
      }
      this.showDialogue(SCRIPTS[npc.scriptId] ?? [`[Missing script: ${npc.scriptId}]`], npc.name);
      return;
    }

    // Check signs
    if (sign) {
      this.showDialogue(SCRIPTS[sign.scriptId] ?? [`[Missing script: ${sign.scriptId}]`]);
    }
  }

  /** "!" over givers with a new quest, "?" over givers waiting for a turn-in, "INN" over innkeepers. */
  private refreshQuestMarkers(): void {
    for (const m of this.questMarkers) m.destroy();
    this.questMarkers = [];
    this.currentZone.npcs.forEach((def, i) => {
      const spr = this.activeNpcs[i];
      const mark = markerFor(this.game, def.questIds) ?? (def.inn ? "INN" : null);
      if (!spr || !mark) return;
      const t = this.add.text(spr.x, spr.y - 27, mark, {
        // whole font pixels at the world's zoom (see gfx/crispText.ts for the 16px grid)
        fontSize: `${(16 * (mark === "INN" ? 2 : 3)) / WORLD_K}px`, fontFamily: UI_FONT, resolution: WORLD_K,
        color: mark === "!" ? "#ffdd44" : mark === "?" ? "#66ddff" : "#ffaa77", stroke: "#000000", strokeThickness: 3,
      }).setOrigin(0.5).setDepth(4);
      this.tweens.add({ targets: t, y: t.y - 3, duration: 500, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      this.questMarkers.push(t);
    });
  }

  /** Pauses the world and opens the pause menu or the merchant's shop (MenuScene resumes both scenes on close). */
  private openMenu(mode: "pause" | "shop" | "inn", shop?: string): void {
    playSfx(this, "select");
    this.scene.pause("UIScene");
    this.scene.launch("MenuScene", { mode, shop });
    this.scene.pause();
  }

  private showDialogue(pages: string[], speaker?: string): void {
    this.dialogueLocked = true;
    this.game.events.emit("dialogue:show", { pages, speaker });
  }

  // ── Wild encounters ───────────────────────────────────────────────────────

  private checkEncounter(): void {
    const tile = this.groundLayer.getTileAt(this.tileX, this.tileY);
    if (tile?.index !== TILE_TALLGRASS) return;
    const pool = this.currentZone.encounterPool;
    if (!pool.length || Math.random() > this.currentZone.encounterRate * ENCOUNTER_RATE_MULT) return;

    const entry = FORCE_SPECIES.length
      ? { speciesId: FORCE_SPECIES[this.forcedCount++ % FORCE_SPECIES.length], minLevel: 3, maxLevel: 5, weight: 1 }
      : pickByWeight(pool);
    const level = Phaser.Math.Between(entry.minLevel, entry.maxLevel);

    const initData: BattleInitData = {
      wildSpeciesId: entry.speciesId,
      wildLevel: level,
      zoneId: this.currentZone.id,
    };
    playSfx(this, "encounter");
    this.scene.pause("UIScene");
    this.scene.launch("BattleScene", initData);
    this.scene.pause();
  }

  // ── Zone transitions ──────────────────────────────────────────────────────

  private checkTransition(): void {
    const t = this.currentZone.transitions.find(
      tr => tr.tileX === this.tileX && tr.tileY === this.tileY,
    );
    if (t) this.transitionToZone(t.targetZoneId, t.spawnX, t.spawnY);
  }

  // ── Day/night ─────────────────────────────────────────────────────────────

  /** Resting at an inn: skip ahead to morning. */
  advanceToMorning(): void {
    this.gameHour = 8;
    this.clockAccMs = 0;
    this.updateDayNight(0);
  }

  private updateDayNight(delta: number): void {
    this.clockAccMs += delta;
    if (this.clockAccMs >= MS_PER_GAME_MINUTE) {
      this.gameHour = (this.gameHour + this.clockAccMs / MS_PER_GAME_MINUTE / 60) % 24;
      this.clockAccMs = 0;
    }

    // Find surrounding keyframes
    let prev = OVERLAY[0];
    let next = OVERLAY[OVERLAY.length - 1];
    for (let i = 0; i < OVERLAY.length - 1; i++) {
      if (this.gameHour >= OVERLAY[i].hour && this.gameHour < OVERLAY[i + 1].hour) {
        prev = OVERLAY[i];
        next = OVERLAY[i + 1];
        break;
      }
    }

    const t = (this.gameHour - prev.hour) / (next.hour - prev.hour);
    const r = Math.round(Phaser.Math.Linear(prev.r, next.r, t));
    const g = Math.round(Phaser.Math.Linear(prev.g, next.g, t));
    const b = Math.round(Phaser.Math.Linear(prev.b, next.b, t));
    const alpha = Phaser.Math.Linear(prev.alpha, next.alpha, t);
    this.dayNightOverlay.setFillStyle(Phaser.Display.Color.GetColor(r, g, b), alpha);
  }

  // ── Animations ────────────────────────────────────────────────────────────

  private registerAnimations(): void {
    const dirs: Direction[] = ["down", "up", "left", "right"];
    for (const dir of dirs) {
      const b = ANIM_BASE[dir];
      if (!this.anims.exists(`walk-${dir}`)) {
        this.anims.create({
          key: `walk-${dir}`,
          frames: this.anims.generateFrameNumbers("player", { frames: [b, b + 1, b, b + 2] }),
          frameRate: 8,
          repeat: -1,
        });
      }
      if (!this.anims.exists(`idle-${dir}`)) {
        this.anims.create({
          key: `idle-${dir}`,
          frames: this.anims.generateFrameNumbers("player", { start: b, end: b }),
          frameRate: 1,
          repeat: 0,
        });
      }
    }
  }
}
