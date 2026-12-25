import type { BattleCreature, StatusCondition } from "@/data/creatures";
import { MOVES, type MoveDef } from "@/data/moves";
import { getTotalEffect } from "@/data/typeChart";

/**
 * Battle maths with no Phaser dependency: BattleScene plays the results out, and the same
 * functions can be run headless to simulate fights when tuning balance.
 */

// ── Stat stages ───────────────────────────────────────────────────────────────

/** Temporary battle modifiers. "attack" and "defense" cover both physical and special moves. */
export type StageStat = "attack" | "defense" | "accuracy";
export type Stages = Record<StageStat, number>;

/** Stages run from -MAX_STAGE to +MAX_STAGE. */
export const MAX_STAGE = 2;

export function newStages(): Stages {
  return { attack: 0, defense: 0, accuracy: 0 };
}

/** Attack / defense multiplier: 0.5, 0.67, 1, 1.5, 2 for stages -2..+2. */
export function stageMult(stage: number): number {
  return stage >= 0 ? (2 + stage) / 2 : 2 / (2 - stage);
}

/** Accuracy multiplier (gentler): 0.6, 0.75, 1, 1.33, 1.67 for stages -2..+2. */
export function accuracyMult(stage: number): number {
  return stage >= 0 ? (3 + stage) / 3 : 3 / (3 - stage);
}

/** Shifts one stage, clamped. Returns false if it was already at the limit. */
export function changeStage(stages: Stages, stat: StageStat, by: number): boolean {
  const next = Math.max(-MAX_STAGE, Math.min(MAX_STAGE, stages[stat] + by));
  if (next === stages[stat]) return false;
  stages[stat] = next;
  return true;
}

// ── Status moves ──────────────────────────────────────────────────────────────

export interface StageEffect { target: "self" | "foe"; changes: Partial<Stages> }

/** Moves that inflict a lasting condition. */
export const CONDITION_MOVES: Partial<Record<string, StatusCondition>> = {
  thunder_wave: "paralysis",
  poison_powder: "poison",
  hypnosis: "sleep",
};

/** Moves that shift stat stages until the fighter leaves the battle. */
export const STAGE_MOVES: Partial<Record<string, StageEffect>> = {
  growl:        { target: "foe",  changes: { attack: -1 } },                // Snarl
  tail_whip:    { target: "foe",  changes: { defense: -1 } },               // Intimidate
  sand_attack:  { target: "foe",  changes: { accuracy: -1 } },              // Dust Cloud
  supersonic:   { target: "foe",  changes: { defense: -2 } },               // Shriek (55% to hit)
  mean_look:    { target: "foe",  changes: { attack: -2 } },                // Evil Eye (5 PP)
  spite:        { target: "foe",  changes: { attack: -1, defense: -1 } },   // Curse
  defense_curl: { target: "self", changes: { defense: 1 } },                // Brace
};

const STAGE_LABELS: Record<StageStat, string> = { attack: "attack", defense: "defense", accuracy: "accuracy" };

/** Applies a stage effect to its target; returns one message per stat. */
export function applyStageEffect(targetName: string, stages: Stages, effect: StageEffect): string[] {
  return (Object.entries(effect.changes) as [StageStat, number][]).map(([stat, by]) => {
    const moved = changeStage(stages, stat, by);
    const label = STAGE_LABELS[stat];
    if (!moved) return `${targetName}'s ${label} won't go any ${by > 0 ? "higher" : "lower"}!`;
    return `${targetName}'s ${label} ${by > 0 ? "rose" : "fell"}${Math.abs(by) > 1 ? " sharply" : ""}!`;
  });
}

// ── Hit and damage rolls ──────────────────────────────────────────────────────

export function rollHit(move: MoveDef, attacker: Stages, rng: () => number = Math.random): boolean {
  return rng() * 100 < move.accuracy * accuracyMult(attacker.accuracy);
}

export interface DamageResult { damage: number; effectiveness: number; isCrit: boolean }

export function calcDamage(
  atk: BattleCreature, def: BattleCreature, moveId: string,
  atkStages: Stages, defStages: Stages, rng: () => number = Math.random,
): DamageResult {
  const move = MOVES[moveId];
  if (!move || move.power === 0) return { damage: 0, effectiveness: 1, isCrit: false };

  const physical = move.category === "physical";
  const atkStat = (physical ? atk.atk : atk.spAtk) * stageMult(atkStages.attack);
  const defStat = (physical ? def.def : def.spDef) * stageMult(defStages.defense);
  const base    = Math.floor(Math.floor((2 * atk.level / 5 + 2) * move.power * atkStat / defStat / 50) + 2);
  const stab    = !move.typeless && atk.types.includes(move.type) ? 1.5 : 1;
  const typeEff = move.typeless ? 1 : getTotalEffect(move.type, def.types);
  const isCrit  = rng() < 0.0625;
  const rnd     = (Math.floor(rng() * 16) + 85) / 100;
  const damage  = Math.max(1, Math.floor(base * stab * typeEff * (isCrit ? 2 : 1) * rnd));
  return { damage, effectiveness: typeEff, isCrit };
}

/**
 * Chance (0..1) to escape a wild fight: 75% at equal speed, better when faster and worse when
 * slower, and each failed try in the same battle adds 15%.
 */
export function fleeChance(speed: number, enemySpeed: number, failedTries: number): number {
  return Math.min(0.95, Math.max(0.3, 0.75 * speed / Math.max(1, enemySpeed)) + 0.15 * failedTries);
}

/** Wild monsters pick at random; bosses usually pick their best-scoring damaging move. */
export function pickEnemyMove(enemy: BattleCreature, target: BattleCreature, isBoss: boolean, rng: () => number = Math.random) {
  const moves = enemy.moves;
  if (isBoss && rng() < 0.65) {
    const score = (id: string) => {
      const m = MOVES[id];
      if (!m || m.power === 0) return 0;
      return m.power * getTotalEffect(m.type, target.types) * (enemy.types.includes(m.type) ? 1.5 : 1);
    };
    return moves.reduce((best, s) => (score(s.moveId) > score(best.moveId) ? s : best), moves[0]);
  }
  return moves[Math.floor(rng() * moves.length)];
}
