import type { CptEntry } from '../types/cpt';
import type { GpciValues } from './gpciLookup';
import { adjustedWorkRvu } from './gpciLookup';

// ── Resolve work RVU for a single entry ─────────────────────────────────────
// Returns GPCI-adjusted work RVU when gpci is provided, raw workRvu otherwise.
function resolveRvu(entry: CptEntry, gpci?: GpciValues): number {
  if (gpci) return adjustedWorkRvu(entry, gpci);
  return entry.workRvu ?? entry.pcRvu; // workRvu preferred, pcRvu legacy fallback
}

// ── Single CPT lookup ──────────────────────────────────────────────────────
// Returns work RVU (or GPCI-adjusted) or null if CPT not found in database.
export function lookupWorkRvu(
  entries: Record<string, CptEntry>,
  cpt: string,
  gpci?: GpciValues,
): number | null {
  const entry = entries[cpt];
  if (!entry) return null;
  return resolveRvu(entry, gpci);
}

// @deprecated — use lookupWorkRvu
export const lookupPcRvu = lookupWorkRvu;

// ── Combo calculation ──────────────────────────────────────────────────────
// Work RVU is not subject to MPPR — each procedure's work stands at full value.
// (MPPR only reduces the PE component of the technical component.)
// `bilateralFlags` lines up with `cpts` (after pairing): a flagged CPT that is
// not itself a bilateral code counts both sides (×BILATERAL_MULTIPLIER).
export function calculateComboRvu(
  entries: Record<string, CptEntry>,
  cpts: string[],
  gpci?: GpciValues,
  bilateralFlags?: boolean[],
): {
  total: number;
  breakdown: Array<{ cpt: string; description: string; raw: number; adjusted: number }>;
} {
  const breakdown = cpts.map((cpt, i) => {
    const entry = entries[cpt];
    const side = entry ? resolveRvu(entry, gpci) : 0;
    const raw = bilateralFlags?.[i] && !NATIVE_BILATERAL.has(cpt) ? +(side * BILATERAL_MULTIPLIER).toFixed(2) : side;
    return {
      cpt,
      description: entry?.description ?? `Unknown CPT ${cpt}`,
      raw,
      adjusted: raw, // No MPPR reduction on work RVU
    };
  });

  const total = +breakdown.reduce((sum, b) => sum + b.adjusted, 0).toFixed(2);

  return { total, breakdown };
}

// ── Technical component (facility-cost reports) ───────────────────────────
// Sum of the CPTs' technical-component RVUs: MPFS national (no GPCI), gross
// (no MPPR — the stored CPTs let a report apply it). Stored on each STUDY so it
// keeps the year's CMS value (owner, 2026-11-03). Empty (null) rather than
// guessed (owner, 2026-11-07, Clyde 261103 #1, #2) when any CPT is:
// - missing from the table;
// - listed with a zero technical value (carrier-priced or unverified);
// A CPT flagged bilateral without a bilateral CPT of its own counts both sides
// (×BILATERAL_MULTIPLIER, owner's billing, 2026-12-07). The 4 paired codes are
// already the bilateral CPT. `bilateralFlags` lines up with `cpts` (as stored,
// after pairing).
export function sumTcRvu(
  entries: Record<string, CptEntry>,
  cpts: string[],
  bilateralFlags?: boolean[],
): number | null {
  let total = 0;
  for (let i = 0; i < cpts.length; i++) {
    const entry = entries[cpts[i]];
    if (!entry || !(entry.tcRvu > 0)) return null;
    total += bilateralFlags?.[i] && !NATIVE_BILATERAL.has(cpts[i]) ? entry.tcRvu * BILATERAL_MULTIPLIER : entry.tcRvu;
  }
  return +total.toFixed(2);
}

// ── Bilateral RVU ──────────────────────────────────────────────────────────
// 4 paired codes have native bilateral CPTs; all others use modifier-50 math (× 1.5).
const BILATERAL_PAIRS: Record<string, string> = {
  '77046': '77047',
  '77048': '77049',
  '78457': '78458',
  '93923': '93924',
};
// CPTs that are themselves bilateral: their own value, never a multiplier, and
// no Bilateral button on Sidecar. The 4 pair targets plus codes defined as both
// sides (Clyde 261207 #1): 73050 shoulders/AC joints, 73521–73523 hips, 73565
// knees.
const NATIVE_BILATERAL = new Set([...Object.values(BILATERAL_PAIRS), '73050', '73521', '73522', '73523', '73565']);
export const isNativeBilateral = (cpt: string): boolean => NATIVE_BILATERAL.has(cpt);
// A bilateral exam without its own bilateral CPT counts both sides: 2× the
// unilateral RVU (owner's billing, 2026-12-07; was 1.5×). Applies to wRVU and
// technical RVU alike.
export const BILATERAL_MULTIPLIER = 2;

export function getBilateralRvu(
  entries: Record<string, CptEntry>,
  cpt: string,
  gpci?: GpciValues,
): { cpt: string; rvu: number } {
  // Already a bilateral code: its own value (Clyde 261207 #2).
  if (NATIVE_BILATERAL.has(cpt)) {
    const own = entries[cpt];
    return { cpt, rvu: own ? resolveRvu(own, gpci) : 0 };
  }
  const pairedCpt = BILATERAL_PAIRS[cpt];

  if (pairedCpt) {
    const pairedEntry = entries[pairedCpt];
    if (pairedEntry) {
      return { cpt: pairedCpt, rvu: resolveRvu(pairedEntry, gpci) };
    }
  }

  // No native bilateral CPT — modifier-50 math: both sides
  const entry = entries[cpt];
  const baseRvu = entry ? resolveRvu(entry, gpci) : 0;
  return { cpt, rvu: +(baseRvu * BILATERAL_MULTIPLIER).toFixed(2) };
}
