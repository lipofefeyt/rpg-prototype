import type Phaser from "phaser";
import { WORLD_K } from "@/config";
import { ZONES } from "@/data/zones";
import { CHAR_W, CHAR_H, LOOKS, renderCharacter, villagerLook, type Look } from "@/gfx/pixelart/characters";

/** Every available look: the designed looks, plus a dyed villager for each other (non-boss) NPC. */
export function allLooks(): Record<string, Look> {
  const looks: Record<string, Look> = { ...LOOKS };
  for (const npc of Object.values(ZONES).flatMap(z => z.npcs)) {
    if (!npc.boss) looks[`npc-${npc.id}`] ??= villagerLook(npc.tint);
  }
  return looks;
}

let looks: Record<string, Look> | undefined;

/**
 * Builds the 3x4 walk-cycle spritesheet texture of one character ("player", "npc-elder", ...) unless
 * it already exists, at overworld resolution (WORLD_K canvas pixels per logical px). Done when a
 * character is first needed, so starting the game doesn't wait for everyone in every zone.
 * Frame index = row * 3 + column, rows = down, up, left, right; columns = idle, step A, step B.
 * Show them at WORLD_SPRITE_SCALE with origin y CHAR_ANCHOR_Y so the feet stand on the tile's bottom edge.
 */
export function ensureCharacterSheet(scene: Phaser.Scene, key: string): void {
  if (scene.textures.exists(key)) return;
  const look = (looks ??= allLooks())[key];
  if (!look) throw new Error(`ensureCharacterSheet: no look for ${key}`);
  const fw = Math.round(CHAR_W * WORLD_K), fh = Math.round(CHAR_H * WORLD_K);
  const frames = renderCharacter(look, WORLD_K);
  const tex = scene.textures.createCanvas(key, fw * 3, fh * 4);
  if (!tex) throw new Error(`ensureCharacterSheet: could not create ${key}`);
  const ctx = tex.getContext();
  frames.forEach((f, i) => ctx.putImageData(new ImageData(f.data, fw, fh), (i % 3) * fw, Math.floor(i / 3) * fh));
  tex.refresh();
  frames.forEach((_, i) => tex.add(i, 0, (i % 3) * fw, Math.floor(i / 3) * fh, fw, fh));
}
