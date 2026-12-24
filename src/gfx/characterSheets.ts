import type Phaser from "phaser";
import { SCREEN_K } from "@/config";
import { ZONES } from "@/data/zones";
import { CHAR_W, CHAR_H, LOOKS, renderCharacter, villagerLook, type Look } from "@/gfx/pixelart/characters";

/** Every sheet to build: the designed looks, plus a dyed villager for each other (non-boss) NPC. */
export function allLooks(): Record<string, Look> {
  const looks: Record<string, Look> = { ...LOOKS };
  for (const npc of Object.values(ZONES).flatMap(z => z.npcs)) {
    if (!npc.boss) looks[`npc-${npc.id}`] ??= villagerLook(npc.tint);
  }
  return looks;
}

/**
 * Builds one 3x4 walk-cycle spritesheet texture per character look (keys "player", "npc-elder", ...),
 * at device resolution (SCREEN_K canvas pixels per logical px). Frame index = row * 3 + column,
 * rows = down, up, left, right; columns = idle, step A, step B. Show them at SPRITE_SCALE with
 * origin y CHAR_ANCHOR_Y so the feet stand on the bottom edge of the tile.
 */
export function genCharacterSheets(scene: Phaser.Scene): void {
  const fw = Math.round(CHAR_W * SCREEN_K), fh = Math.round(CHAR_H * SCREEN_K);
  for (const [key, look] of Object.entries(allLooks())) {
    const frames = renderCharacter(look, SCREEN_K);
    const tex = scene.textures.createCanvas(key, fw * 3, fh * 4);
    if (!tex) throw new Error(`genCharacterSheets: could not create ${key}`);
    const ctx = tex.getContext();
    frames.forEach((f, i) => ctx.putImageData(new ImageData(f.data, fw, fh), (i % 3) * fw, Math.floor(i / 3) * fh));
    tex.refresh();
    frames.forEach((_, i) => tex.add(i, 0, (i % 3) * fw, Math.floor(i / 3) * fh, fw, fh));
  }
}
