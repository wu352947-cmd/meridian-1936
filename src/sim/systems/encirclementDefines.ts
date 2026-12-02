/**
 * Centralized Encirclement, Warning & Breakout constants (Combat Batch B).
 * All fixed-point integer/permille values for strict cross-platform determinism.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */

/** Daily max-organization loss for encircled brigades: 30 permille = -3% / day (no natural recovery). */
export const ENCIRCLED_ORG_LOSS_PERMILLE_PER_DAY = 30;

/** Days of continuous encirclement before trapped brigades surrender / are wiped out. */
export const ENCIRCLED_SURRENDER_DAYS = 6;

/** Attack multiplier bonus when an encircled brigade executes a Breakout order (+250 permille = +25%). */
export const BREAKOUT_ATTACK_BONUS_PERMILLE = 250;

/** Extra strength/org loss applied to attacking brigades when a Breakout attempt fails (+150 permille = +15%). */
export const BREAKOUT_FAIL_EXTRA_LOSS_PERMILLE = 150;

/** Maximum enemy province captures away from full encirclement to trigger a cut-off warning. */
export const ENCIRCLE_WARNING_MAX_GAP = 1;
