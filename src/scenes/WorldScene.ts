import Phaser from "phaser";
import { type Direction } from "@/types";
import { TILE_SIZE, MS_PER_GAME_MINUTE, TILE_GRASS, TILE_PATH, TILE_TALLGRASS, TILE_CAVE_FLOOR } from "@/constants";
import {
  ENCOUNTER_RATE_MULT, FORCE_SPECIES, applyScreenScale, CANVAS_W, CANVAS_H, WORLD_K, WORLD_VIEW_W, WORLD_VIEW_H,
} from "@/config";
import { ZONES, npcClaims, type ZoneDef, type NpcDef, type SignDef } from "@/data/zones";
import type { BattleInitData } from "@/scenes/BattleScene";
import { SCRIPTS } from "@/data/scripts";
import { playSfx } from "@/audio/sound";
import { playMusic } from "@/audio/music";
import { createGroundImages } from "@/gfx/groundArt";
import { BOSS_SCALE, CHAR_SCALE, FEET_Y, heroSheet, playStanding, standFrame, walkFrame, worldSheet } from "@/gfx/worldSprites";
import { UI_FONT } from "@/gfx/crispText";
import { BOSSES, bossFlag } from "@/data/bosses";
import { hasFlag } from "@/systems/playerState";
import { getTouchState, type TouchState } from "@/systems/touchInput";
import { vibrate } from "@/systems/haptics";
import { autosave, type WorldSaveState } from "@/systems/saveLoad";
import {
  acceptQuest, markerFor, pickNpcQuest, progressText, recordVisit, turnInQuest,
} from "@/systems/quests";

/** Speeds in logical px per ms: one tile in 200 ms walking, 125 ms running. */
const WALK_SPEED = TILE_SIZE / 200, RUN_SPEED = TILE_SIZE / 125;
/** Running takes longer strides: the walk cycle advances this much per px compared to walking. */
const RUN_STRIDE = 0.7;
/** After a hitch (loading, a notification...) don't make up for more than this much time at once. */
const MAX_STEP_MS = 100;

/** Rounds a logical position to whole canvas pixels, so nothing in the world shimmers as it moves. */
const snap = (v: number) => Math.round(v * WORLD_K) / WORLD_K;
/** Where someone standing on a tile has their feet: in its middle, near the bottom edge. */
const footX = (tileX: number) => tileX * TILE_SIZE + TILE_SIZE / 2;
const footY = (tileY: number) => tileY * TILE_SIZE + TILE_SIZE - 1;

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

const OPPOSITE: Record<Direction, Direction> = { up: "down", down: "up", left: "right", right: "left" };

const DIRECTIONS: Direction[] = ["up", "down", "left", "right"];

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
  private runKey!: Phaser.Input.Keyboard.Key;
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

  private direction: Direction = "down";
  private isMoving = false; // between two tiles, or changing zone
  private changingZone = false;
  private stepLeft = 0;     // logical px still to go to reach the tile being walked to
  private turnedBack = false; // walking back to the tile this step started from
  private nextTurn: Direction | null = null; // asked for between two tiles, taken at the next one even if let go of
  private walked = 0;       // logical px walked since last standing still, picks the walk frame
  private talkingTo: { sprite: Phaser.GameObjects.Sprite; facing: Direction } | null = null;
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
    this.isMoving = this.changingZone = this.turnedBack = false;
    this.talkingTo = null;
    const hero = heroSheet((this.game.registry.get("starterSpeciesId") as number | undefined) ?? 4);
    this.player = this.add.sprite(footX(this.tileX), footY(this.tileY), hero, standFrame(this.direction))
      .setDepth(rowDepth(this.tileY)).setScale(CHAR_SCALE).setOrigin(0.5, FEET_Y);

    // ── Zone (tilemap + NPCs) ────────────────────────────────────────────────
    this.setupZone(startZone);
    this.refreshQuestMarkers();

    // ── Camera ──────────────────────────────────────────────────────────────
    // Default (centre) origin, which setBounds assumes. Phaser would round the scroll to whole logical
    // px, a visible jerk of WORLD_K canvas pixels, so centreCamera rounds to canvas pixels instead.
    applyScreenScale(this, false, WORLD_K).setRoundPixels(false);
    this.centreCamera();

    // ── Input ────────────────────────────────────────────────────────────────
    this.cursors = this.input.keyboard!.createCursorKeys();
    this.wasd = {
      up:    this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      down:  this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      left:  this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      right: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };
    this.runKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT);
    this.actionKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.Z);
    this.menuKeys = [Phaser.Input.Keyboard.KeyCodes.X, Phaser.Input.Keyboard.KeyCodes.M, Phaser.Input.Keyboard.KeyCodes.ESC]
      .map(code => this.input.keyboard!.addKey(code));
    this.touch = getTouchState(this.game);

    this.stand();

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
      if (this.talkingTo) { playStanding(this, this.talkingTo.sprite, this.talkingTo.facing); this.talkingTo = null; }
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

    if (this.changingZone) { this.takeButtons(); return; }
    if (!this.isMoving && this.handleButtons()) return;
    this.walk(Math.min(delta, MAX_STEP_MS));
  }

  /** Reads and clears the one-shot touches. */
  private takeButtons() {
    const { menuPressed, actionPressed, tap } = this.touch;
    this.touch.menuPressed = this.touch.actionPressed = false;
    this.touch.tap = null;
    return { menuPressed, actionPressed, tap };
  }

  /** The menu and action buttons and taps, which wait until the player is standing on a tile. True if one did something. */
  private handleButtons(): boolean {
    const { menuPressed, actionPressed, tap } = this.takeButtons();
    if (menuPressed || this.menuKeys.some(k => Phaser.Input.Keyboard.JustDown(k))) {
      this.stand();
      this.openMenu("pause");
      return true;
    }
    if (!this.requireZRelease && (Phaser.Input.Keyboard.JustDown(this.actionKey) || actionPressed)) {
      this.stand();
      this.tryInteract();
      return true;
    }
    const tapped = tap && this.tappedNeighbour(tap);
    if (tapped) {
      vibrate();
      this.direction = tapped;
      this.stand();
      this.tryInteract();
      return true;
    }
    return false;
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
    this.isMoving = this.changingZone = true; // block input during transition
    this.stand();
    playSfx(this, "door");
    this.cameras.main.fadeOut(200, 0, 0, 0);
    this.cameras.main.once("camerafadeoutcomplete", () => {
      this.setupZone(ZONES[targetId]);
      this.refreshQuestMarkers();
      this.tileX = spawnX;
      this.tileY = spawnY;
      this.player.setPosition(footX(this.tileX), footY(this.tileY)).setDepth(rowDepth(this.tileY));
      this.centreCamera();
      this.cameras.main.fadeIn(200, 0, 0, 0);
      this.cameras.main.once("camerafadeincomplete", () => {
        this.isMoving = this.changingZone = false;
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
    const spr = this.add.sprite(footX(def.tileX), footY(def.tileY), worldSheet(def.id))
      .setDepth(rowDepth(def.tileY)).setScale(def.boss ? BOSS_SCALE : CHAR_SCALE).setOrigin(0.5, FEET_Y);
    playStanding(this, spr, def.facing);
    return spr.setVisible(this.isNpcActive(def));
  }

  // ── Movement ──────────────────────────────────────────────────────────────

  /** The directions being held, the one to try first at the front: the newest key, or where the stick points most. */
  private readInput(): Direction[] {
    const keys = DIRECTIONS
      .map(dir => ({ dir, since: Math.max(0, ...[this.cursors[dir], this.wasd[dir]].filter(k => k.isDown).map(k => k.timeDown)) }))
      .filter(k => k.since > 0)
      .sort((a, b) => b.since - a.since)
      .map(k => k.dir);
    const dirs = keys.length ? keys : this.touch.dirs;
    return dirs.filter(d => d !== OPPOSITE[dirs[0]]);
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

  /**
   * Starts walking to the next tile in the first of [dirs] that is free, so holding a diagonal slides
   * along walls. If none is, just turns towards the first.
   */
  private tryStep(dirs: Direction[]): boolean {
    if (!dirs.length) return false;
    const free = dirs.find(d => this.isWalkable(this.tileX + DIR_DELTA[d].dx, this.tileY + DIR_DELTA[d].dy));
    this.direction = free ?? dirs[0];
    if (!free) return false;
    const { dx, dy } = DIR_DELTA[free];
    this.tileX += dx;
    this.tileY += dy;
    this.isMoving = true;
    this.stepLeft = TILE_SIZE;
    this.player.setDepth(rowDepth(this.tileY));
    return true;
  }

  /** Turns around between two tiles, without finishing the step first. */
  private turnBack(): void {
    const { dx, dy } = DIR_DELTA[this.direction];
    this.tileX -= dx;
    this.tileY -= dy;
    this.stepLeft = TILE_SIZE - this.stepLeft;
    this.direction = OPPOSITE[this.direction];
    this.turnedBack = !this.turnedBack;
    this.player.setDepth(rowDepth(this.tileY));
  }

  /**
   * Moves the player on for [ms], starting the next tile with whatever is left over from the last:
   * while a direction is held the speed never changes and the walk cycle never restarts.
   */
  private walk(ms: number): void {
    const held = this.readInput();
    if (this.isMoving && held.length) {
      if (held[0] === OPPOSITE[this.direction]) this.turnBack();
      this.nextTurn = held[0] === this.direction ? null : held[0];
    }
    const running = this.runKey.isDown || this.touch.run;
    let px = ms * (running ? RUN_SPEED : WALK_SPEED);
    while (px > 0) {
      if (!this.isMoving) {
        const dirs = held.length ? held : this.nextTurn ? [this.nextTurn] : [];
        this.nextTurn = null;
        if (!this.tryStep(dirs)) { this.stand(); return; }
      }
      const go = Math.min(px, this.stepLeft);
      px -= go;
      this.stepLeft -= go;
      this.walked += go * (running ? RUN_STRIDE : 1);
      if (this.stepLeft <= 0) {
        this.isMoving = false;
        if (this.turnedBack) this.turnedBack = false; // never left this tile
        else if (this.arrive()) return;
        if (this.touch.menuPressed || this.touch.actionPressed || this.touch.tap) break; // answered next frame, on this tile
      }
    }
    const { dx, dy } = DIR_DELTA[this.direction];
    this.player.anims.stop();
    this.player.setFrame(walkFrame(this.direction, this.walked))
      .setPosition(snap(footX(this.tileX) - dx * this.stepLeft), snap(footY(this.tileY) - dy * this.stepLeft));
    this.centreCamera();
  }

  /** Stops on the current tile. */
  private stand(): void {
    this.walked = 0;
    this.nextTurn = null;
    this.player.setPosition(footX(this.tileX), footY(this.tileY));
    playStanding(this, this.player, this.direction);
    this.centreCamera();
  }

  /** What happens on reaching a tile. True if the walk ends here (another zone, or a fight). */
  private arrive(): boolean {
    if (this.checkTransition()) return true;
    const fight = this.checkEncounter();
    autosave(this.game, this.getSaveState());
    if (fight) this.stand();
    return fight;
  }

  /** Keeps the player in the middle of the screen, except near the zone's edges. */
  private centreCamera(): void {
    const cam = this.cameras.main;
    const midY = this.player.y - TILE_SIZE / 2 + 1; // the middle of the tile, not the feet
    cam.setScroll(snap(cam.clampX(this.player.x - cam.width / 2)), snap(cam.clampY(midY - cam.height / 2)));
  }

  // ── Interaction ───────────────────────────────────────────────────────────

  /** Who or what is next to the player in [dir]. */
  private neighbour(dir: Direction): { npc?: NpcDef; sign?: SignDef } {
    const tx = this.tileX + DIR_DELTA[dir].dx;
    const ty = this.tileY + DIR_DELTA[dir].dy;
    const sign = this.currentZone.signs.find(s => s.tileX === tx && s.tileY === ty);
    // NPCs: the one on that tile, or else one whose space starts there (see npcClaims)
    const active = this.currentZone.npcs.filter(n => this.isNpcActive(n));
    const npc = active.find(n => n.tileX === tx && n.tileY === ty)
      ?? (sign ? undefined : active.find(n => npcClaims(n, tx, ty)));
    return { npc, sign };
  }

  /** The direction of the person or sign next to the player that a tap at [tap] (canvas px) landed on, if any. */
  private tappedNeighbour(tap: { x: number; y: number }): Direction | undefined {
    const { x, y } = this.cameras.main.getWorldPoint(tap.x, tap.y);
    const near = (tileX: number, tileY: number, halfW: number, h: number) =>
      Math.abs(x - footX(tileX)) <= halfW && y <= footY(tileY) + 6 && y >= footY(tileY) - h;
    return DIRECTIONS.find(dir => {
      const { npc, sign } = this.neighbour(dir);
      if (npc) return near(npc.tileX, npc.tileY, npc.boss ? 22 : 13, npc.boss ? 52 : 40);
      return !!sign && near(sign.tileX, sign.tileY, 11, 20);
    });
  }

  private tryInteract(): void {
    const { npc, sign } = this.neighbour(this.direction);
    if (npc?.boss) {
      this.pendingBoss = npc.boss;
      this.showDialogue(SCRIPTS[npc.scriptId] ?? [`[Missing script: ${npc.scriptId}]`], npc.name);
      return;
    }
    if (npc) {
      const sprite = this.activeNpcs[this.currentZone.npcs.indexOf(npc)];
      this.talkingTo = { sprite, facing: npc.facing };
      playStanding(this, sprite, OPPOSITE[this.direction]); // they look at whoever is talking to them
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
      const t = this.add.text(spr.x, spr.y - 36, mark, {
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

  /** True if a wild monster attacks. */
  private checkEncounter(): boolean {
    const tile = this.groundLayer.getTileAt(this.tileX, this.tileY);
    if (tile?.index !== TILE_TALLGRASS) return false;
    const pool = this.currentZone.encounterPool;
    if (!pool.length || Math.random() > this.currentZone.encounterRate * ENCOUNTER_RATE_MULT) return false;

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
    return true;
  }

  // ── Zone transitions ──────────────────────────────────────────────────────

  /** True if this tile leads to another zone. */
  private checkTransition(): boolean {
    const t = this.currentZone.transitions.find(
      tr => tr.tileX === this.tileX && tr.tileY === this.tileY,
    );
    if (t) this.transitionToZone(t.targetZoneId, t.spawnX, t.spawnY);
    return !!t;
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
}
