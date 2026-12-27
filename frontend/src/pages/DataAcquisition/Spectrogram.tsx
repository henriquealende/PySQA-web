/**
 * Spectrograms of the recorder, computed in the browser: a rolling one of what the microphone hears now
 * (monitoring and recording) and a still one of a whole take. They are for watching the signal; the
 * analyses are done in Post-Processing.
 */
import { useEffect, useRef, useState } from 'react'
import { useT } from '../../i18n'
import { usePrefs, useTheme } from '../../store/usePrefs'
import { themeColor } from '../../utils/chartTheme'

const ROWS = 180
const F_LO = 20
const F_HI = 20000
const RANGE_DB = 80
const AXIS_W = 34
const AXIS_H = 16
const WINDOWS = [5, 10, 30]
const SIZES = [1024, 2048, 4096]
// Live and review canvases share one height (on a phone, the same as the other charts of the app)
const PLOT_CLASS = 'block w-full h-[44dvh] min-h-[280px] sm:h-[220px] sm:min-h-0 rounded border border-border'

// magma, the default of the Post-Processing spectrogram
const STOPS = [[0, 0, 4], [28, 16, 68], [79, 18, 123], [129, 37, 129], [181, 54, 122],
               [229, 80, 100], [251, 135, 97], [254, 194, 135], [252, 253, 191]]
const LUT = Array.from({ length: 256 }, (_, i) => {
  const x = (i / 255) * (STOPS.length - 1)
  const k = Math.min(STOPS.length - 2, Math.floor(x))
  return [0, 1, 2].map(c => Math.round(STOPS[k][c] + (STOPS[k + 1][c] - STOPS[k][c]) * (x - k)))
})

const cc = (colour: string) => themeColor(colour, usePrefs.getState().resolved)

/** dB of the colour scale's top: full scale, or the same in dB SPL when the microphone is calibrated. */
const dbOffset = (calibrationPa?: number | null) =>
  calibrationPa ? 20 * Math.log10(calibrationPa / Math.SQRT2 / 20e-6) : 0

/** Column maker: Hann-windowed FFT of `n` samples, peak level (dBFS) in ROWS log-spaced frequency bands. */
function makeAnalyzer(n: number, sampleRate: number) {
  const win = new Float64Array(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2)
  const rev = new Uint32Array(n), re = new Float64Array(n), im = new Float64Array(n)
  let winSum = 0
  for (let i = 0; i < n; i++) { win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n); winSum += win[i] }
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = -Math.sin(2 * Math.PI * i / n) }
  const bits = Math.log2(n)
  for (let i = 0; i < n; i++) {
    let r = 0
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b)
    rev[i] = r
  }
  const fMax = Math.min(F_HI, sampleRate / 2)
  const edge = (r: number) => F_LO * Math.pow(fMax / F_LO, r / ROWS) * n / sampleRate   // in FFT bins

  return (pcm: Float32Array, start: number): Float32Array => {
    for (let i = 0; i < n; i++) { re[rev[i]] = (pcm[start + i] ?? 0) * win[i]; im[rev[i]] = 0 }
    for (let len = 2; len <= n; len <<= 1) {
      const step = n / len, half = len >> 1
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < half; k++) {
          const a = i + k, b = a + half, c = cos[k * step], s = sin[k * step]
          const vr = re[b] * c - im[b] * s, vi = re[b] * s + im[b] * c
          re[b] = re[a] - vr; im[b] = im[a] - vi
          re[a] += vr; im[a] += vi
        }
      }
    }
    const power = (k: number) => re[k] * re[k] + im[k] * im[k]
    const col = new Float32Array(ROWS)
    for (let r = 0; r < ROWS; r++) {
      const lo = edge(r), hi = edge(r + 1)
      let p = 0
      if (Math.floor(hi) > Math.ceil(lo)) {
        for (let k = Math.ceil(lo); k <= Math.floor(hi) && k <= n / 2; k++) p = Math.max(p, power(k))
      } else {                                    // band narrower than one bin: interpolate between bins
        const x = (lo + hi) / 2, k = Math.floor(x)
        p = power(k) + (power(Math.min(n / 2, k + 1)) - power(k)) * (x - k)
      }
      col[r] = 20 * Math.log10(2 * Math.sqrt(p) / winSum + 1e-12)
    }
    return col
  }
}

/** Keeps a canvas at the pixel size it is shown at, calling `onResize` when that changes. */
function useCanvasSize(ref: React.RefObject<HTMLCanvasElement>, onResize: () => void) {
  const cb = useRef(onResize); cb.current = onResize
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ro = new ResizeObserver(([entry]) => {
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.round(entry.contentRect.width * dpr)
      canvas.height = Math.round(entry.contentRect.height * dpr)
      cb.current()
    })
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [ref])
}

/** Draws axes and the columns given by `columnAt(fraction of the time axis)`. */
function paint(
  canvas: HTMLCanvasElement, sampleRate: number, calibrationPa: number | null | undefined,
  columnAt: ((x: number) => Float32Array | null) | null,
  labels: { left: string; right: string }, opts: { message?: string; marker?: number | null } = {},
) {
  const dpr = window.devicePixelRatio || 1
  const cw = canvas.width / dpr, ch = canvas.height / dpr
  if (!cw || !ch) return
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = cc('#0f1923'); ctx.fillRect(0, 0, cw, ch)
  const pw = cw - AXIS_W, ph = ch - AXIS_H
  const top = dbOffset(calibrationPa) - 10

  const empty = cc('#0f1923').match(/\w\w/g)!.slice(-3).map(h => parseInt(h, 16))
  if (columnAt) {
    const nx = Math.max(1, Math.min(900, Math.round(pw)))
    const img = new ImageData(nx, ROWS)
    const offset = dbOffset(calibrationPa)
    for (let x = 0; x < nx; x++) {
      const col = columnAt((x + 0.5) / nx)
      for (let r = 0; r < ROWS; r++) {
        const at = ((ROWS - 1 - r) * nx + x) * 4
        const level = col ? (col[r] + offset - (top - RANGE_DB)) / RANGE_DB : -1
        const rgb = col ? LUT[Math.max(0, Math.min(255, Math.round(level * 255)))] : empty
        img.data[at] = rgb[0]; img.data[at + 1] = rgb[1]; img.data[at + 2] = rgb[2]; img.data[at + 3] = 255
      }
    }
    const off = document.createElement('canvas')
    off.width = nx; off.height = ROWS
    off.getContext('2d')!.putImageData(img, 0, 0)
    ctx.drawImage(off, AXIS_W, 0, pw, ph)
  }

  ctx.font = '10px Inter,ui-sans-serif,sans-serif'
  ctx.fillStyle = cc('#6f8fa8')
  const fMax = Math.min(F_HI, sampleRate / 2)
  for (const f of [20, 100, 1000, 10000]) {
    if (f > fMax) continue
    const y = ph - Math.log(f / F_LO) / Math.log(fMax / F_LO) * ph
    ctx.textAlign = 'right'; ctx.fillStyle = cc('#6f8fa8')
    ctx.fillText(f < 1000 ? `${f}` : `${f / 1000}k`, AXIS_W - 4, Math.max(9, Math.min(ph, y + 3)))
  }
  ctx.textAlign = 'left'; ctx.fillText(labels.left, AXIS_W, ch - 4)
  ctx.textAlign = 'right'; ctx.fillText(labels.right, cw - 4, ch - 4)
  ctx.textAlign = 'center'
  ctx.fillText(`${Math.round(top - RANGE_DB)} … ${Math.round(top)} ${calibrationPa ? 'dB SPL' : 'dBFS'}`, AXIS_W + pw / 2, ch - 4)

  if (opts.marker != null && opts.marker > 0 && opts.marker < 1) {
    ctx.fillStyle = cc('#ed693b'); ctx.fillRect(AXIS_W + opts.marker * pw, 0, 2, ph)
  }
  if (opts.message) {
    ctx.fillStyle = cc('#6b8aa3'); ctx.font = '12px Inter,ui-sans-serif,sans-serif'
    ctx.fillText(opts.message, AXIS_W + pw / 2, ph / 2 + 4)
  }
}

// ── Live ──────────────────────────────────────────────────────────────────────

export function LiveSpectrogram({ analyser, sampleRate, recording, calibrationPa, idleMessage }: {
  analyser: AnalyserNode | null; sampleRate: number; recording: boolean
  calibrationPa?: number | null; idleMessage?: string
}) {
  const t = useT()
  const theme = useTheme()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [windowSec, setWindowSec] = useState(10)
  const [size, setSize] = useState(2048)
  const history = useRef<{ t: number; col: Float32Array }[]>([])
  const recStart = useRef<number | null>(null)
  const redraw = useRef<() => void>(() => {})
  useCanvasSize(canvasRef, () => redraw.current())

  useEffect(() => { recStart.current = recording ? performance.now() / 1000 : null }, [recording])
  useEffect(() => { history.current = [] }, [analyser])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const labels = { left: `−${windowSec} s`, right: t('rec.gram.now') }
    if (!analyser) {
      redraw.current = () => paint(canvas, sampleRate, calibrationPa, null, labels, { message: idleMessage })
      redraw.current()
      return
    }
    const rate = analyser.context.sampleRate
    const column = makeAnalyzer(size, rate)
    const buf = new Float32Array(analyser.fftSize)
    let raf = 0, last = 0
    redraw.current = () => {
      const now = performance.now() / 1000
      const list = history.current
      let i = 0
      paint(canvas, rate, calibrationPa, x => {
        const at = now - windowSec * (1 - x)
        while (i + 1 < list.length && list[i + 1].t <= at) i++
        // nothing for the time before the first column, nor across a pause (tab in the background)
        return list.length && list[i].t <= at && at - list[i].t < 0.2 ? list[i].col : null
      }, labels, { marker: recStart.current == null ? null : 1 - (now - recStart.current) / windowSec })
    }
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const now = performance.now() / 1000
      if (now - last < 1 / 40) return
      last = now
      analyser.getFloatTimeDomainData(buf)
      const list = history.current
      list.push({ t: now, col: column(buf, buf.length - size) })
      while (list.length && list[0].t < now - WINDOWS[WINDOWS.length - 1] - 1) list.shift()
      if (canvas.clientWidth) redraw.current()     // hidden on a phone: keep the history, skip the drawing
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [analyser, sampleRate, windowSec, size, calibrationPa, idleMessage, t, theme])

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>{t('rec.gram.window')}</span>
        <div className="seg" role="group" aria-label={t('rec.gram.window')}>
          {WINDOWS.map(w => <button key={w} type="button" aria-pressed={windowSec === w} onClick={() => setWindowSec(w)}>{w} s</button>)}
        </div>
        <label className="flex items-center gap-1.5">
          {t('rec.gram.resolution')}
          <select value={size} onChange={e => setSize(Number(e.target.value))}
            className="bg-panel border border-field rounded px-1.5 py-1 text-xs text-fg">
            {SIZES.map(n => <option key={n} value={n}>{t(`rec.gram.res${n}`)}</option>)}
          </select>
        </label>
      </div>
      <canvas ref={canvasRef} className={PLOT_CLASS} role="img" aria-label={t('rec.gram.live')} />
    </div>
  )
}

// ── Whole take ────────────────────────────────────────────────────────────────

export function StaticSpectrogram({ pcm, sampleRate, calibrationPa, playProgress = 0 }: {
  pcm: Float32Array; sampleRate: number; calibrationPa?: number | null; playProgress?: number
}) {
  const t = useT()
  const theme = useTheme()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const columns = useRef<Float32Array[]>([])
  useCanvasSize(canvasRef, () => setWidth(canvasRef.current?.width ?? 0))

  useEffect(() => {
    if (!width) return
    const size = 2048
    const column = makeAnalyzer(size, sampleRate)
    const n = Math.min(900, width)
    columns.current = Array.from({ length: n }, (_, i) =>
      column(pcm, Math.round((i + 0.5) / n * pcm.length - size / 2)))
  }, [pcm, sampleRate, width])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !width) return
    const cols = columns.current
    paint(canvas, sampleRate, calibrationPa, x => cols[Math.floor(x * cols.length)] ?? null,
      { left: '0 s', right: `${(pcm.length / sampleRate).toFixed(1)} s` },
      { marker: playProgress || null })
  }, [pcm, sampleRate, width, calibrationPa, playProgress, theme])

  return <canvas ref={canvasRef} className={PLOT_CLASS} role="img" aria-label={t('rec.gram.title')} />
}
