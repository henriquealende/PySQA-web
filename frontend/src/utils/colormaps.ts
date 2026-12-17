/**
 * Perceptual colour maps that Plotly.js does not ship (magma, inferno, plasma; #153): Plotly only knows a fixed list of named
 * scales (Viridis, Hot, Jet, Greys, ...), and an unknown name such as 'Magma' silently falls back to a blue-grey-red diverging scale.
 * 17 stops sampled from matplotlib's maps (the colour maps of van der Walt & Smith, CC0). The arrays are drawn as they are in both
 * themes: `themeFigure` (utils/chartTheme.ts) leaves every array of FIXED_SCALES untouched.
 */
type Scale = [number, string][]

const MAGMA: Scale = [[0, '#000004'], [0.0625, '#0a0822'], [0.125, '#1d1147'], [0.1875, '#36106b'], [0.25, '#51127c'], [0.3125, '#6a1c81'], [0.375, '#832681'], [0.4375, '#9c2e7f'], [0.5, '#b73779'], [0.5625, '#d0416f'], [0.625, '#e75263'], [0.6875, '#f56b5c'], [0.75, '#fc8961'], [0.8125, '#fea772'], [0.875, '#fec488'], [0.9375, '#fde2a3'], [1, '#fcfdbf']]
const INFERNO: Scale = [[0, '#000004'], [0.0625, '#0b0724'], [0.125, '#210c4a'], [0.1875, '#3d0965'], [0.25, '#57106e'], [0.3125, '#71196e'], [0.375, '#8a226a'], [0.4375, '#a32c61'], [0.5, '#bc3754'], [0.5625, '#d24644'], [0.625, '#e45a31'], [0.6875, '#f1731d'], [0.75, '#f98e09'], [0.8125, '#fcac11'], [0.875, '#f9cb35'], [0.9375, '#f2ea69'], [1, '#fcffa4']]
const PLASMA: Scale = [[0, '#0d0887'], [0.0625, '#310597'], [0.125, '#4c02a1'], [0.1875, '#6600a7'], [0.25, '#7e03a8'], [0.3125, '#9511a1'], [0.375, '#aa2395'], [0.4375, '#bc3587'], [0.5, '#cc4778'], [0.5625, '#da5a6a'], [0.625, '#e66c5c'], [0.6875, '#f0804e'], [0.75, '#f89540'], [0.8125, '#fdac33'], [0.875, '#fdc527'], [0.9375, '#f8df25'], [1, '#f0f921']]

/** Named maps of the colour-map menus (spectrogram, orders) to what Plotly draws. */
const SCALES: Record<string, Scale | string> = {
  magma: MAGMA, inferno: INFERNO, plasma: PLASMA, viridis: 'Viridis', hot: 'Hot', jet: 'Jet', greys: 'Greys',
}

/** Scales the light theme must not remap (sequential maps read the same on dark and white). */
export const FIXED_SCALES: ReadonlySet<unknown> = new Set<unknown>([MAGMA, INFERNO, PLASMA])

/** The Plotly colorscale of a menu name (`magma` when unknown). */
export function colorscaleOf(name: string | null | undefined): Scale | string {
  return SCALES[(name ?? '').toLowerCase()] ?? MAGMA
}
