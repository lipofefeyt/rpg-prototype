import Phaser from "phaser";
import { playSfx } from "@/audio/sound";
import { fighterWidth, middleY, playFighterAnim } from "@/gfx/battleSprites";

/**
 * Battle movements. Each fighter has idle and attack frames (gfx/battleSprites.ts); lunges, recoil
 * and projectiles are tweens on top of them.
 *
 * All functions expect the sprite to stand with its origin on the ground and to have its resting
 * position stored via `anchor()`. Only one "action" runs per sprite at a time: actions stop the
 * idle loop first and `startIdle()` it afterwards.
 */

/** Remembers the sprite's resting pose so actions can always return to it. */
export function anchor(sprite: Phaser.GameObjects.Sprite): void {
  sprite.setData("baseX", sprite.x).setData("baseY", sprite.y).setData("baseScale", sprite.scaleX);
}

function base(sprite: Phaser.GameObjects.Sprite) {
  return {
    x: sprite.getData("baseX") as number,
    y: sprite.getData("baseY") as number,
    s: (sprite.getData("baseScale") as number) ?? 1,
  };
}

function resetPose(sprite: Phaser.GameObjects.Sprite): void {
  const b = base(sprite);
  sprite.setPosition(b.x, b.y).setScale(b.s).setAngle(0).setAlpha(1);
}

/** The idle frames: breathing, or beating wings. */
export function startIdle(sprite: Phaser.GameObjects.Sprite): void {
  stopIdle(sprite);
  playFighterAnim(sprite, "idle");
}

export function stopIdle(sprite: Phaser.GameObjects.Sprite): void {
  // Kill every tween on the sprite so a new action can never fight a leftover one for control
  // of the same properties.
  sprite.scene?.tweens.killTweensOf(sprite);
  sprite.anims.stop();
  if (sprite.getData("baseX") !== undefined) sprite.setScale(base(sprite).s);
}

/** Slide in from off-screen (dir -1 = from the left, +1 = from the right). */
export function playEntrance(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, dir: -1 | 1, onDone?: () => void): void {
  startIdle(sprite);
  const b = base(sprite);
  sprite.setPosition(b.x + dir * 120, b.y).setAlpha(0);
  scene.tweens.add({
    targets: sprite, x: b.x, alpha: 1, duration: 420, ease: "Cubic.easeOut",
    onComplete: () => { resetPose(sprite); onDone?.(); },
  });
}

/** Pop-in used when a new fighter is sent into battle. */
export function playSendIn(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite): void {
  stopIdle(sprite);
  resetPose(sprite);
  sprite.setVisible(true);
  playSfx(scene, "sendIn");
  const b = base(sprite);
  sprite.setScale(b.s * 0.2).setAlpha(0.2);
  scene.tweens.add({
    targets: sprite, scaleX: b.s, scaleY: b.s, alpha: 1, duration: 260, ease: "Back.easeOut",
    onComplete: () => { resetPose(sprite); startIdle(sprite); },
  });
}

export interface AttackOpts {
  /** +1 = target is to the right of the attacker, -1 = to the left. */
  dir: -1 | 1;
  /** "melee" lunges into the target; "cast" rears back and fires a projectile. */
  style: "melee" | "cast";
  /** Projectile / flash colour for casts. */
  color: number;
  /** Target sprite (for projectile aim). */
  target: Phaser.GameObjects.Sprite;
}

/** Plays the attacker's animation; [onImpact] fires at the moment the hit lands, [onDone] when the attacker has settled. */
export function playAttack(
  scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, opts: AttackOpts,
  onImpact: () => void, onDone: () => void,
): void {
  stopIdle(sprite);
  resetPose(sprite);
  const b = base(sprite);

  const settle = () => {
    playFighterAnim(sprite, "recover", 280);
    scene.tweens.add({
      targets: sprite, x: b.x, y: b.y, duration: 280, ease: "Quad.easeInOut",
      onComplete: () => { resetPose(sprite); startIdle(sprite); onDone(); },
    });
  };

  if (opts.style === "melee") {
    // step back -> dash up to the target while swinging -> impact -> return
    const reach = Math.abs(opts.target.x - b.x) - (fighterWidth(sprite) + fighterWidth(opts.target)) * 0.45;
    const nearY = (b.y + opts.target.y) / 2;
    scene.tweens.add({
      targets: sprite, x: b.x - opts.dir * 14, duration: 140, ease: "Quad.easeOut",
      onComplete: () => {
        playSfx(scene, "swing");
        playFighterAnim(sprite, "swing", 330);
        scene.tweens.add({
          targets: sprite, x: b.x + opts.dir * reach, y: nearY, duration: 300, ease: "Cubic.easeIn",
          onComplete: () => { onImpact(); scene.time.delayedCall(140, settle); },
        });
      },
    });
    return;
  }

  // cast: the casting (or bow-drawing) frames with a growing glow, then a projectile flies to the target
  playSfx(scene, "cast");
  playFighterAnim(sprite, "swing", 420);
  const glow = scene.add.circle(sprite.x + opts.dir * fighterWidth(sprite) * 0.5, middleY(sprite), 5, opts.color, 0.9).setDepth(sprite.depth + 1);
  scene.tweens.add({
    targets: glow, scale: 3, duration: 420, ease: "Sine.easeIn",
    onComplete: () => {
      scene.tweens.add({
        targets: glow, x: opts.target.x, y: middleY(opts.target), scale: 2.2, duration: 240, ease: "Quad.easeIn",
        onComplete: () => {
          // impact burst
          scene.tweens.add({ targets: glow, scale: 8, alpha: 0, duration: 200, onComplete: () => glow.destroy() });
          onImpact();
          settle();
        },
      });
    },
  });
}

/** Self-targeted / status move: a quick pulse with a colour ring. */
export function playBuff(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, color: number, onDone: () => void): void {
  stopIdle(sprite);
  resetPose(sprite);
  const b = base(sprite);
  const ring = scene.add.ellipse(sprite.x, sprite.y - 4, fighterWidth(sprite) * 0.45, 12, color, 0.7).setDepth(sprite.depth - 1);
  scene.tweens.add({ targets: ring, scaleX: 3.2, scaleY: 2.4, alpha: 0, duration: 380, ease: "Quad.easeOut", onComplete: () => ring.destroy() });
  scene.tweens.add({
    targets: sprite, scaleY: b.s * 1.12, scaleX: b.s * 0.94, duration: 160, yoyo: true, repeat: 1, ease: "Sine.easeInOut",
    onComplete: () => { resetPose(sprite); startIdle(sprite); onDone(); },
  });
}

/** Recoil + flash when hit (replaces the plain shake). */
export function playHit(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, dir: -1 | 1, onDone: () => void): void {
  stopIdle(sprite);
  resetPose(sprite);
  const b = base(sprite);
  sprite.setTintFill(0xffffff);
  scene.time.delayedCall(70, () => sprite.clearTint());
  scene.tweens.add({
    targets: sprite, x: b.x + dir * 12, angle: dir * 6, duration: 60, yoyo: true, repeat: 2, ease: "Linear",
    onComplete: () => { resetPose(sprite); startIdle(sprite); onDone(); },
  });
}

/** Knocked out: sink, fade and flatten. */
export function playFaint(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, onDone: () => void): void {
  playSfx(scene, "faint");
  stopIdle(sprite);
  resetPose(sprite);
  const b = base(sprite);
  scene.tweens.add({
    targets: sprite, y: b.y + 14, scaleY: b.s * 0.15, scaleX: b.s * 1.15, alpha: 0, duration: 520, ease: "Quad.easeIn",
    onComplete: onDone,
  });
}

/** Tamed by a charm: the monster shrinks into a glowing mote. */
export function playTamed(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, onDone: () => void): void {
  playSfx(scene, "charm");
  stopIdle(sprite);
  resetPose(sprite);
  const b = base(sprite);
  scene.tweens.add({
    targets: sprite, scale: b.s * 0.05, y: b.y - sprite.displayHeight * 0.4, alpha: 0.4, duration: 380, ease: "Back.easeIn",
    onComplete: () => { sprite.setVisible(false); onDone(); },
  });
}

/** Charm shake: a short wobble (works on any game object, e.g. the charm). */
export function playWobble(scene: Phaser.Scene, obj: Phaser.GameObjects.GameObject & { angle: number }): void {
  playSfx(scene, "wobble");
  scene.tweens.add({ targets: obj, angle: { from: -12, to: 12 }, duration: 90, yoyo: true, repeat: 2, onComplete: () => { obj.angle = 0; } });
}
