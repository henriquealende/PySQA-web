/**
 * Pure helpers of the MDOF modal analysis view (#50): stabilization codes, pole picking and the MAC colours.
 * No React, no store: tested by dev-tests/test_modal_ui.js.
 */
import type { ModalOrder, ModalPole } from '../api/frfApi'

/** Stability codes of processing/modal.py, from the least to the most stable. */
export const CODES = ['o', 'f', 'd', 'v', 's'] as const
export type StabCode = typeof CODES[number]

export const CODE_STYLE: Record<StabCode, { color: string; symbol: string; size: number }> = {
  o: { color: '#5b6b7d', symbol: 'circle-open', size: 5 },
  f: { color: '#60a5fa', symbol: 'triangle-up-open', size: 7 },
  d: { color: '#c084fc', symbol: 'square-open', size: 6 },
  v: { color: '#ffa94d', symbol: 'diamond-open', size: 7 },
  s: { color: '#50b89e', symbol: 'cross-thin-open', size: 8 },
}

/** The poles of every order grouped by code, ready to become one scatter trace per code. */
export function byCode(orders: ModalOrder[]): Record<StabCode, ModalPole[]> {
  const out = { o: [], f: [], d: [], v: [], s: [] } as Record<StabCode, ModalPole[]>
  for (const o of orders) {
    o.fn_hz.forEach((fn, k) => {
      const c = (CODES as readonly string[]).includes(o.code[k]) ? (o.code[k] as StabCode) : 'o'
      out[c].push({ fn_hz: fn, zeta: o.zeta[k], lambda_re: o.lambda_re[k], lambda_im: o.lambda_im[k], order: o.order })
    })
  }
  return out
}

/** Relative frequency distance under which a clicked pole counts as one already chosen (the same mode). */
export const SAME_MODE = 0.005

/** A click on a pole: removes the chosen pole of the same mode, or adds the clicked one (kept sorted by frequency). */
export function togglePole(picked: ModalPole[], pole: ModalPole, tol = SAME_MODE): ModalPole[] {
  const k = picked.findIndex((q) => Math.abs(q.fn_hz / pole.fn_hz - 1) < tol)
  if (k >= 0) {
    // the same pole clicked again: remove it; another pole of the same mode (other order): take it instead
    const same = Math.abs(picked[k].lambda_re - pole.lambda_re) < 1e-9 && Math.abs(picked[k].lambda_im - pole.lambda_im) < 1e-9
    const rest = picked.filter((_, i) => i !== k)
    return same ? rest : [...rest, pole].sort((a, b) => a.fn_hz - b.fn_hz)
  }
  return [...picked, pole].sort((a, b) => a.fn_hz - b.fn_hz)
}

/** MAC value -> label colour: diagonal and values near 1 dark text on bright cells. */
export function macTextColor(v: number, theme: 'dark' | 'light' = 'dark'): string {
  // light theme (#56): the scale runs white -> teal, so the text turns white only on the deep end
  if (theme === 'light') return v > 0.75 ? '#ffffff' : '#14212d'
  return v > 0.6 ? '#0b141d' : '#e2e8f0'
}

/** Pairs of different modes whose shapes look alike (auto-MAC above the limit): maybe one mode picked twice. */
export function similarPairs(automac: number[][], limit = 0.9): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < automac.length; i++) for (let j = i + 1; j < automac.length; j++) if (automac[i][j] > limit) out.push([i, j])
  return out
}

/** CSV of the fitted modes (one row per mode; shapes as magnitude and phase per point). */
export function modesCsv(modes: { fn_hz: number; zeta: number; mpc: number; shape_mag: number[]; shape_phase_deg: number[] }[], rows: string[],
  head: { mode: string; fn: string; zeta: string; mpc: string; mag: string; phase: string }): string {
  const h = [head.mode, head.fn, head.zeta, head.mpc, ...rows.flatMap((r) => [`${head.mag} ${r}`, `${head.phase} ${r}`])]
  const lines = modes.map((m, i) => [i + 1, m.fn_hz.toFixed(4), (m.zeta * 100).toFixed(4), m.mpc,
    ...m.shape_mag.flatMap((v, k) => [v, m.shape_phase_deg[k]])].join(','))
  return [h.map((x) => `"${x}"`).join(','), ...lines].join('\n')
}
