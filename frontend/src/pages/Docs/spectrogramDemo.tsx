/** Animated spectrogram of the Data Acquisition documentation: the trade-off between time and frequency resolution. */
import { useMemo, useState } from 'react'
import { Chart, ax } from './demos'
import { Choice, PlayButton, Stats, fft, useL, useTicker } from './anim'
import { colorscaleOf } from '../../utils/colormaps'

const FS = 48000, DUR = 3, F_TOP = 3000, HOP = 480      // one column every 10 ms

/** Two tones 60 Hz apart, a rising sweep and two clicks 30 ms apart. */
function testSignal() {
  const x = new Float64Array(FS * DUR)
  for (let i = 0; i < x.length; i++) {
    const t = i / FS
    x[i] = 0.2 * Math.sin(2 * Math.PI * 1000 * t) + 0.2 * Math.sin(2 * Math.PI * 1060 * t) + 0.15 * Math.sin(2 * Math.PI * (1500 * t + 200 * t * t))
  }
  for (const at of [1.5, 1.53]) for (let k = 0; k < 24; k++) x[Math.round(at * FS) + k] += 3
  return x
}

function spectrogram(x: Float64Array, nfft: number) {
  const win = Array.from({ length: nfft }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / nfft))
  const rows = Math.floor(F_TOP * nfft / FS) + 1
  const times: number[] = []
  const z: number[][] = Array.from({ length: rows }, () => [])
  for (let centre = 0; centre <= x.length; centre += HOP) {
    const re = new Float64Array(nfft), im = new Float64Array(nfft)
    for (let i = 0; i < nfft; i++) re[i] = (x[centre - nfft / 2 + i] ?? 0) * win[i]
    fft(re, im)
    times.push(centre / FS)
    for (let k = 0; k < rows; k++) z[k].push(Math.max(-80, 20 * Math.log10(4 * Math.hypot(re[k], im[k]) / nfft + 1e-12)))
  }
  return { times, freqs: Array.from({ length: rows }, (_, k) => k * FS / nfft), z }
}

export function SpectrogramDemo() {
  const { l, n } = useL()
  const [nfft, setNfft] = useState(2048)
  const { ref, t, playing, toggle } = useTicker(10)
  const signal = useMemo(testSignal, [])
  const s = useMemo(() => spectrogram(signal, nfft), [signal, nfft])
  const now = t === 0 ? DUR : Math.min(DUR, (t % 5) * 0.9)          // fills from left to right, then holds
  const cols = s.times.filter((v) => v <= now).length
  return (
    <div ref={ref} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Choice label={l('Resolução', 'Resolution')} value={nfft} onChange={setNfft}
          options={[1024, 2048, 4096].map((v) => ({ value: v, label: l(`${n(v)} pontos`, `${n(v)} points`) }))} />
        <PlayButton playing={playing} onClick={toggle} />
      </div>
      <Chart height={300} data={[{ x: s.times.slice(0, cols), y: s.freqs, z: s.z.map((r) => r.slice(0, cols)), type: 'heatmap',
        colorscale: colorscaleOf('magma') as any, zmin: -80, zmax: 0, colorbar: { title: { text: 'dB' }, thickness: 10, len: 0.9, tickfont: { size: 10 } } }]}
        layout={{ xaxis: ax(l('Tempo (s)', 'Time (s)'), { range: [0, DUR] }), yaxis: ax(l('Frequência (Hz)', 'Frequency (Hz)'), { range: [0, F_TOP] }), hovermode: 'closest' }} />
      <Stats items={[
        { title: l('Espaço entre linhas (Δf)', 'Line spacing (Δf)'), value: `${n(FS / nfft, 1)} Hz`, hint: 'fs / N' },
        { title: l('Duração da janela', 'Window length'), value: `${n(nfft / FS * 1000, 0)} ms`, hint: 'N / fs' },
        { title: l('Tons a 60 Hz um do outro', 'Tones 60 Hz apart'), value: nfft >= 4096 ? l('Separados', 'Separated') : l('Fundidos', 'Merged') },
        { title: l('Estalos a 30 ms um do outro', 'Clicks 30 ms apart'), value: nfft <= 1024 ? l('Separados', 'Separated') : l('Fundidos', 'Merged') },
      ]} />
    </div>
  )
}
