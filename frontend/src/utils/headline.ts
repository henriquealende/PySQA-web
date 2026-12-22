/**
 * The headline value of a metric result, the number the result card shows large (#280): exports and the report write the same one, with
 * its name, so a spreadsheet never says "Global value 21.6" while the screen shows N5 = 21.96. Pure: `dev-tests/test_headline.js`.
 */
export type Method = 'stationary' | 'timevarying'
export interface HeadlineInput {
  global?: number | null
  stats?: { exceeded?: Partial<Record<'5' | '10' | '50' | '90' | '95', number>> } | null
}
/** `kind`: which value it is — the stationary N or N5 of the ISO 532-1 loudness, or the metric's global value. */
export interface Headline { kind: 'n5' | 'nst' | 'global'; value: number | null }

export function headlineOf(metricKey: string, r: HeadlineInput | null | undefined, method: Method | undefined): Headline {
  if (!r) return { kind: 'global', value: null }
  if (metricKey === 'loudness_zwk') {
    const n5 = r.stats?.exceeded?.['5']
    // the card's rule: N5 for the time-varying method (the default) when the curve gave one, else the stationary N
    if ((method ?? 'timevarying') === 'timevarying' && n5 !== undefined && n5 !== null) return { kind: 'n5', value: n5 }
    return { kind: 'nst', value: r.global ?? null }
  }
  return { kind: 'global', value: r.global ?? null }
}

/** Statistics of a metric over time as rows (label key / value), for the export's statistics sheet. */
export const STAT_ORDER = ['5', '10', '50', '90', '95'] as const
