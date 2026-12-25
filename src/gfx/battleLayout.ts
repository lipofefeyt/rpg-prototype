import { BASE_WIDTH, LOGICAL_H, LOGICAL_W, SAFE_INSET_X } from "@/config";

/**
 * Where everything goes in a battle, in logical px. The field takes the whole width of the screen, with
 * an HP panel in each top corner above its fighter; the bar below holds the text and four buttons (side
 * by side on phones, text above the buttons on squarer screens).
 */
const WIDE = LOGICAL_W >= 600;
const EDGE = LOGICAL_W > BASE_WIDTH ? SAFE_INSET_X : 8; // clear of the camera cutout on wide screens
const GAP = 6;
const INNER_W = LOGICAL_W - EDGE * 2;

const BAR_H = WIDE ? 98 : 140;
export const FIELD_H = LOGICAL_H - BAR_H;
export const HORIZON_Y = Math.round(FIELD_H * 0.52);

/** Where the fighters' feet are. */
export const PLAYER_POS = { x: Math.round(LOGICAL_W * 0.28), y: FIELD_H - 12 };
export const WILD_POS = { x: Math.round(LOGICAL_W * 0.72), y: FIELD_H - 28 };

const HP_W = Math.min(260, Math.floor((INNER_W - GAP * 2) / 2)), HP_H = 44;
const HP_NUMBERS_W = 50; // room for "100/100" after the player's bar
export const HP_BAR_H = 9;
const hpPanel = (x: number, numbers: boolean) => ({
  x, y: 8, w: HP_W, h: HP_H,
  barX: x + 29, barY: 8 + 28, barW: HP_W - 29 - 10 - (numbers ? HP_NUMBERS_W : 0),
});
export const PLAYER_HP = hpPanel(EDGE, true);
export const WILD_HP = hpPanel(LOGICAL_W - EDGE - HP_W, false);

/** The tallest a fighter can be without reaching the HP panels. */
export const MAX_FIGHTER_H = WILD_POS.y - (WILD_HP.y + WILD_HP.h) - 2;

/** The text: `w` when it has the bar to itself, `promptW` when buttons are showing too. */
const TEXT_W = WIDE ? Math.round(INNER_W * 0.35) : INNER_W;
const TEXT_ROW_H = 40; // the text's own row, on squarer screens
const BACK_W = WIDE ? 110 : 80, BACK_H = WIDE ? 36 : 30;
export const TEXT = { x: EDGE, y: FIELD_H + 9, w: INNER_W, promptW: WIDE ? TEXT_W - GAP * 2 : INNER_W - BACK_W - GAP * 2 };
export const BACK = {
  x: WIDE ? EDGE : EDGE + INNER_W - BACK_W,
  y: WIDE ? LOGICAL_H - GAP - BACK_H : FIELD_H + GAP + 2,
  w: BACK_W, h: BACK_H,
};

/** The 2x2 buttons, in reading order. */
export const CELLS = [0, 1, 2, 3].map(i => {
  const x0 = WIDE ? EDGE + TEXT_W : EDGE, y0 = FIELD_H + 2 + GAP + (WIDE ? 0 : TEXT_ROW_H);
  const w = Math.floor((EDGE + INNER_W - x0 - GAP) / 2), h = Math.floor((LOGICAL_H - y0 - GAP * 2) / 2);
  return { x: x0 + (i % 2) * (w + GAP), y: y0 + (i >> 1) * (h + GAP), w, h };
});

export function inside(r: { x: number; y: number; w: number; h: number }, x: number, y: number, slop = GAP / 2): boolean {
  return x >= r.x - slop && x <= r.x + r.w + slop && y >= r.y - slop && y <= r.y + r.h + slop;
}
