/**
 * Data Acquisition — Phase 1 + 2 + 3 + Análise Comparativa Python
 *
 * Phase 1: device selector, VU meter, MediaRecorder → WAV, send to Post-Processing
 * Phase 2: live FFT spectrum, clipping indicator, download WAV, max duration
 * Phase 3: AudioWorklet (Float32 PCM), pre-roll buffer, level-triggered recording
 * Gap fixes: live waveform, accept/decline gate, fixed duration input, overload protection,
 *            volume/mute playback, CSV export, delete confirmation, trigger edge,
 *            countdown visor, VU peak-hold, FFT average mode, silence stop (any mode)
 */

import InfoTip from '../../components/ui/InfoTip'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Mic, Square, Send, Trash2, RefreshCw, Play, Pause,
  ChevronRight, Download, Timer, Zap, Radio, Volume2, VolumeX,
  CheckCircle, XCircle, AlertTriangle,
} from 'lucide-react'
import { useStore } from '../../store/useStore'
import { uploadFiles, setCalibration as apiSetCalibration } from '../../api/audioApi'
import { deviceKeys as micDeviceKeys, getCalibration, removeCalibration, sensitivityFromPa } from '../../api/micCalibration'
import type { MicCalibration } from '../../api/micCalibration'
import SplMeter, { levelBus } from './SplMeter'
import CalibrationWizard from './CalibrationWizard'
import { RECORDER_WORKLET_URL } from './worklet'
import { toast } from '../../store/useToast'
import { saveTake, deleteTake, loadTakes } from '../../api/recordingsStore'
import { useNavigate } from 'react-router'
import { t as tr, useT, useLang } from '../../i18n'
import BugReportButton from '../../components/BugReportButton'
import { provenanceLines } from '../../api/provenance'
import { sensorWords } from '../../api/sensorMeta'
import { handoffCalibration } from '../../utils/handoff'
import { canAskMic, contextOptions, isAppleMobile, micErrorKey } from '../../utils/micAccess'
import { logEvent } from '../../store/useEventLog'
import { messageOf } from '../../api/errors'
import { usePrefs, useTheme } from '../../store/usePrefs'
import { themeColor } from '../../utils/chartTheme'
import { averageTakes, bakeCalibration, channelKeys, encodeWav, joinChunks, MAX_REC_CHANNELS, uncalibratedChannels, workletChannels } from '../../utils/multichannel'
import type { ChannelMode } from '../../utils/multichannel'
import { sensorLine, sensorOfMic, useOfChoice, type SensorSnapshot, type SensorUse } from '../../utils/sensors'
import { LiveSpectrogram, StaticSpectrogram } from './Spectrogram'
/** canvas colours are written for the dark theme; read at every draw so a theme switch shows on the next frame (#56) */
const cc = (c: string) => themeColor(c, usePrefs.getState().resolved)

// ── Types ─────────────────────────────────────────────────────────────────────

interface DeviceInfo { deviceId: string; label: string }
interface Recording  {
  id: string; name: string; blob: Blob; durationSec: number; url: string
  bitDepth: number; sr: number; device: string; capturedAt: string; mode: string
  calibrationPa?: number | null      // Pa at full scale, when the microphone was calibrated
  sensors?: { channel: number; sensor: SensorSnapshot }[]   // the microphones of the account behind it (#401)
  channels?: number                  // channels of the file (absent: 1)
}
type CaptureMode = 'immediate' | 'triggered'
type DurMode     = 'free' | 'fixed'
type TrigEdge    = 'rising' | 'falling'
type RecState    = 'idle' | 'armed' | 'waiting' | 'recording' | 'reviewing' | 'busy'

// ── Utility ───────────────────────────────────────────────────────────────────

const fmtTime = (s: number) =>
  `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`
const dbToLinear = (db: number) => Math.pow(10, db/20)

// ── VU Meter — with peak-hold and decay ───────────────────────────────────────

function VUMeter({ analyser, onClip, height = 64 }: { analyser: AnalyserNode|null; onClip:()=>void; height?: number }) {
  const theme = useTheme()   // redraw on a theme switch (#56)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rafRef    = useRef<number>(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    // DPR-aware sizing via ResizeObserver
    let W = 0, H = 0
    const ro = new ResizeObserver(entries => {
      const dpr = window.devicePixelRatio || 1
      const rect = entries[0].contentRect
      W = Math.round(rect.width  * dpr)
      H = Math.round(rect.height * dpr)
      canvas.width  = W
      canvas.height = H
    })
    ro.observe(canvas)

    if (!analyser) {
      return () => { ro.disconnect(); cancelAnimationFrame(rafRef.current) }
    }

    const buf = new Float32Array(analyser.fftSize)
    const dpr = window.devicePixelRatio || 1
    // Tick-mark positions on a -60..0 dB scale
    const TICKS = [-60, -48, -36, -24, -18, -12, -6, -3, 0]
    const toX = (db: number) => Math.max(0, Math.min(W, ((db + 60) / 60) * W))
    let peakHold = 0, peakHoldTimer = 0

    const draw = () => {
      rafRef.current = requestAnimationFrame(draw)
      if (W === 0 || H === 0) return
      analyser.getFloatTimeDomainData(buf)
      let peak = 0, sumSq = 0
      for (let i = 0; i < buf.length; i++) {
        const v = Math.abs(buf[i]); if (v > peak) peak = v; sumSq += v * v
      }
      const rms    = Math.sqrt(sumSq / buf.length)
      const peakDb = 20 * Math.log10(Math.max(peak, 1e-9))
      const rmsDb  = 20 * Math.log10(Math.max(rms,  1e-9))
      if (peak >= 1.0) onClip()

      // Peak-hold: 18 frames ≈ 600ms at 30fps, then decay
      if (peak > peakHold) { peakHold = peak; peakHoldTimer = 18 }
      else if (peakHoldTimer > 0) peakHoldTimer--
      else peakHold *= 0.97

      const ctx = canvas.getContext('2d')!
      ctx.save(); ctx.scale(dpr, dpr)
      const cw = W / dpr, ch = H / dpr

      // Background
      const BAR_Y = Math.max(12, ch * 0.2), BAR_H = Math.max(14, ch * 0.4)
      ctx.fillStyle = cc('#0f1923'); ctx.fillRect(0, 0, cw, ch)
      ctx.fillStyle = cc('#1c2a38'); ctx.beginPath()
      ;(ctx as any).roundRect(0, BAR_Y, cw, BAR_H, 3); ctx.fill()

      // Colour gradient bar (RMS level)
      const rmsX = toX(rmsDb) / dpr
      if (rmsX > 0) {
        const grad = ctx.createLinearGradient(0, 0, cw, 0)
        grad.addColorStop(0,    cc('#50b89e'))
        grad.addColorStop(0.72, cc('#ffa94d'))
        grad.addColorStop(1,    cc('#ed693b'))
        ctx.fillStyle = grad; ctx.beginPath()
        ;(ctx as any).roundRect(0, BAR_Y, rmsX, BAR_H, 3); ctx.fill()
      }

      // Instant-peak line
      const pkX = toX(peakDb) / dpr
      ctx.fillStyle = peakDb > -3 ? cc('#ed693b') : cc('rgba(255,255,255,0.85)')
      ctx.fillRect(pkX - 1, BAR_Y - 1, 2, BAR_H + 2)

      // Peak-hold line
      const phDb = 20 * Math.log10(Math.max(peakHold, 1e-9))
      const phX  = toX(phDb) / dpr
      ctx.fillStyle = cc('#fbbf24')
      ctx.fillRect(phX - 1, BAR_Y - 1, 2, BAR_H + 2)

      // Tick marks + labels below bar
      const LABEL_Y = BAR_Y + BAR_H + 9
      ctx.font = `${Math.round(9 * dpr) / dpr}px Inter,ui-sans-serif,sans-serif`
      ctx.textAlign = 'center'
      for (const db of TICKS) {
        const tx = toX(db) / dpr
        ctx.strokeStyle = cc('#6f8fa8'); ctx.lineWidth = 0.75
        ctx.beginPath(); ctx.moveTo(tx, BAR_Y + BAR_H + 1); ctx.lineTo(tx, BAR_Y + BAR_H + 5); ctx.stroke()
        if (db === 0 || db % 12 === 0 || db === -3 || db === -6) {
          ctx.fillStyle = db >= -3 ? cc('#ed693b') : cc('#5a7a94')
          ctx.fillText(db === 0 ? '0' : `${db}`, tx, LABEL_Y)
        }
      }

      // dBFS readout (right-aligned, top of bar)
      ctx.textAlign = 'right'; ctx.fillStyle = peakDb > -3 ? cc('#ed693b') : cc('#8ab4c9')
      ctx.font = `bold ${Math.round(10 * dpr) / dpr}px Inter,ui-sans-serif,sans-serif`
      ctx.fillText(`${peakDb.toFixed(1)} dBFS`, cw - 4, BAR_Y - 3)

      ctx.restore()
    }
    draw()
    return () => { ro.disconnect(); cancelAnimationFrame(rafRef.current) }
  }, [analyser, onClip, theme])

  return (
    <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: `${height}px` }} />
  )
}

// ── Live Waveform — rolling window ────────────────────────────────────────────

interface LiveWaveformProps {
  bufRef: React.MutableRefObject<Float32Array>
  posRef: React.MutableRefObject<number>
  sampleRate: number
  windowSec?: number
  /** When set, the canvas shows only the grid and this message (microphone closed) */
  idleMessage?: string
}

function LiveWaveform({ bufRef, posRef, sampleRate, windowSec = 3, idleMessage }: LiveWaveformProps) {
  const theme = useTheme()   // redraw on a theme switch (#56)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rafRef    = useRef<number>(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    let W = 0, H = 0

    const ro = new ResizeObserver(entries => {
      const rect = entries[0].contentRect
      W = Math.round(rect.width  * dpr)
      H = Math.round(rect.height * dpr)
      canvas.width  = W
      canvas.height = H
      if (idleMessage) draw()
    })
    ro.observe(canvas)

    const capacity = bufRef.current.length

    const draw = () => {
      if (!idleMessage) rafRef.current = requestAnimationFrame(draw)     // a closed microphone needs one still frame, not 60 per second
      if (W === 0 || H === 0) return
      const buf = bufRef.current
      const pos = posRef.current
      const windowSamples = windowSec * sampleRate
      const displayLen = Math.min(pos, windowSamples)

      const ctx = canvas.getContext('2d')!
      ctx.save(); ctx.scale(dpr, dpr)
      const cw = W / dpr, ch = H / dpr, midY = ch / 2

      ctx.fillStyle = cc('#0f1923'); ctx.fillRect(0, 0, cw, ch)

      // Grid lines
      ctx.strokeStyle = cc('#1e2f40'); ctx.lineWidth = 0.5
      ctx.beginPath(); ctx.moveTo(0, midY); ctx.lineTo(cw, midY); ctx.stroke()
      const y6 = midY - dbToLinear(-6) * midY * 0.9
      ctx.strokeStyle = cc('#172535')
      ctx.beginPath(); ctx.moveTo(0, y6);       ctx.lineTo(cw, y6);       ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, ch - y6);  ctx.lineTo(cw, ch - y6);  ctx.stroke()

      // dB labels on left
      ctx.fillStyle = cc('#6f8fa8'); ctx.font = `9px Inter,ui-sans-serif,sans-serif`; ctx.textAlign = 'left'
      ctx.fillText('0 dBFS', 3, midY - 3)
      ctx.fillText('-6', 3, y6 - 3)

      if (idleMessage) {
        ctx.fillStyle = cc('#6b8aa3'); ctx.font = '12px Inter,ui-sans-serif,sans-serif'; ctx.textAlign = 'center'
        ctx.fillText(idleMessage, cw / 2, midY + 4)
        ctx.restore(); return
      }
      if (displayLen < 2) { ctx.restore(); return }

      // Waveform: min/max per pixel column, so short peaks and clipping stay visible
      ctx.strokeStyle = cc('#50b89e'); ctx.lineWidth = 1; ctx.beginPath()
      const start = pos - displayLen
      const clipX: number[] = []
      for (let i = 0; i < cw; i++) {
        const a = Math.floor(start + (i / cw) * displayLen)
        const b = Math.max(a + 1, Math.floor(start + ((i + 1) / cw) * displayLen))
        let lo = Infinity, hi = -Infinity
        for (let s = a; s < b; s++) {
          const v = buf[((s % capacity) + capacity) % capacity]
          if (v < lo) lo = v
          if (v > hi) hi = v
        }
        ctx.moveTo(i + 0.5, midY - hi * midY * 0.9)
        ctx.lineTo(i + 0.5, midY - lo * midY * 0.9 + 0.5)
        if (hi >= 0.999 || lo <= -0.999) clipX.push(i + 0.5)
      }
      ctx.stroke()
      ctx.strokeStyle = cc('#ed693b'); ctx.beginPath()
      for (const x of clipX) { ctx.moveTo(x, 0); ctx.lineTo(x, ch) }
      ctx.stroke()
      ctx.restore()
    }
    draw()
    return () => { ro.disconnect(); cancelAnimationFrame(rafRef.current) }
  }, [bufRef, posRef, sampleRate, windowSec, idleMessage, theme])

  return (
    <canvas ref={canvasRef}
      className="block w-full h-[44dvh] min-h-[280px] sm:h-[120px] sm:min-h-0 rounded border border-border" />
  )
}

// ── Live FFT — with average mode ──────────────────────────────────────────────

const FFT_SIZE   = 4096
const DB_MIN     = -90
const DB_MAX     = 0
const FREQ_LINES = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]

function LiveSpectrum({ analyser, sampleRate, thresholdDb, showThreshold, avgMode, idleMessage }: {
  analyser: AnalyserNode|null; sampleRate: number; idleMessage?: string
  thresholdDb?: number; showThreshold?: boolean; avgMode?: boolean
}) {
  const theme = useTheme()   // redraw on a theme switch (#56)
  const t = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rafRef    = useRef<number>(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    let W = 0, H = 0
    let onResize: (() => void) | null = null

    const ro = new ResizeObserver(entries => {
      const rect = entries[0].contentRect
      W = Math.round(rect.width  * dpr)
      H = Math.round(rect.height * dpr)
      canvas.width  = W
      canvas.height = H
      onResize?.()
    })
    ro.observe(canvas)

    if (!analyser) {
      // Microphone closed: one still frame (grid and a hint), redrawn on resize
      const drawIdle = () => {
        if (W === 0 || H === 0) return
        const ctx = canvas.getContext('2d')!
        ctx.save(); ctx.scale(dpr, dpr)
        const cw = W / dpr, ch = H / dpr
        const fmax = sampleRate / 2
        ctx.fillStyle = cc('#0f1923'); ctx.fillRect(0, 0, cw, ch)
        ctx.font = '9px Inter,ui-sans-serif,sans-serif'
        for (let db = DB_MIN; db <= DB_MAX; db += 10) {
          const y = ch - ((db - DB_MIN) / (DB_MAX - DB_MIN)) * ch
          ctx.strokeStyle = cc('#1e2f40'); ctx.lineWidth = 0.5
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cw, y); ctx.stroke()
          if (db !== DB_MIN) { ctx.fillStyle = cc('#6f8fa8'); ctx.textAlign = 'left'; ctx.fillText(`${db}`, 3, y - 2) }
        }
        for (const f of FREQ_LINES) {
          if (f < 20 || f > fmax) continue
          const x = (Math.log10(f / 20) / Math.log10(fmax / 20)) * cw
          ctx.strokeStyle = cc('#1e2f40'); ctx.lineWidth = 0.5
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ch); ctx.stroke()
          ctx.fillStyle = cc('#6f8fa8'); ctx.textAlign = 'center'
          ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, ch - 3)
        }
        if (idleMessage) {
          ctx.fillStyle = cc('#6b8aa3'); ctx.font = '12px Inter,ui-sans-serif,sans-serif'; ctx.textAlign = 'center'
          ctx.fillText(idleMessage, cw / 2, ch / 2)
        }
        ctx.restore()
      }
      onResize = drawIdle
      drawIdle()
      return () => { ro.disconnect(); cancelAnimationFrame(rafRef.current) }
    }

    analyser.fftSize = FFT_SIZE
    analyser.smoothingTimeConstant = avgMode ? 0 : 0.8
    const buf      = new Float32Array(analyser.frequencyBinCount)
    const fftSum   = new Float32Array(analyser.frequencyBinCount)
    const dispBuf  = new Float32Array(analyser.frequencyBinCount)
    let fftCount   = 0
    const nyq  = sampleRate / 2
    const FMIN = 20, FMAX = nyq

    const freqToX = (f: number, cw: number) => (Math.log10(f / FMIN) / Math.log10(FMAX / FMIN)) * cw
    const dbToY   = (db: number, ch: number) => ch - ((db - DB_MIN) / (DB_MAX - DB_MIN)) * ch

    const draw = () => {
      rafRef.current = requestAnimationFrame(draw)
      if (W === 0 || H === 0 || !analyser) return
      analyser.getFloatFrequencyData(buf)

      if (avgMode) {
        const binHz = nyq / buf.length
        for (let i = 0; i < buf.length; i++) {
          const f = i * binHz; if (f < FMIN || f > FMAX) continue
          fftSum[i] += Math.pow(10, buf[i] / 10)
        }
        fftCount++
        for (let i = 0; i < dispBuf.length; i++)
          dispBuf[i] = fftCount > 0 ? 10 * Math.log10(Math.max(fftSum[i] / fftCount, 1e-30)) : buf[i]
      } else {
        fftCount = 0; fftSum.fill(0)
        for (let i = 0; i < dispBuf.length; i++) dispBuf[i] = buf[i]
      }

      const ctx = canvas.getContext('2d')!
      ctx.save(); ctx.scale(dpr, dpr)
      const cw = W / dpr, ch = H / dpr

      ctx.fillStyle = cc('#0f1923'); ctx.fillRect(0, 0, cw, ch)

      // Horizontal dB grid
      for (let db = DB_MIN; db <= DB_MAX; db += 10) {
        const y = dbToY(db, ch)
        ctx.strokeStyle = cc('#1e2f40'); ctx.lineWidth = 0.5
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cw, y); ctx.stroke()
        if (db !== DB_MIN) {
          ctx.fillStyle = cc('#6f8fa8'); ctx.font = '9px Inter,ui-sans-serif,sans-serif'
          ctx.textAlign = 'left'; ctx.fillText(`${db}`, 3, y - 2)
        }
      }

      // Vertical frequency grid
      for (const f of FREQ_LINES) {
        if (f < FMIN || f > FMAX) continue
        const x = freqToX(f, cw)
        ctx.strokeStyle = cc('#1e2f40'); ctx.lineWidth = 0.5
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ch); ctx.stroke()
        ctx.fillStyle = cc('#6f8fa8'); ctx.font = '9px Inter,ui-sans-serif,sans-serif'; ctx.textAlign = 'center'
        ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, ch - 3)
      }

      // Trigger threshold
      if (showThreshold && thresholdDb !== undefined) {
        const ty = dbToY(thresholdDb, ch)
        ctx.strokeStyle = cc('#fbbf2480'); ctx.lineWidth = 1; ctx.setLineDash([5, 4])
        ctx.beginPath(); ctx.moveTo(0, ty); ctx.lineTo(cw, ty); ctx.stroke()
        ctx.setLineDash([])
        ctx.fillStyle = cc('#fbbf24'); ctx.font = '9px Inter,ui-sans-serif,sans-serif'; ctx.textAlign = 'right'
        ctx.fillText(t('rec.canvas.trig', { db: thresholdDb }), cw - 4, ty - 3)
      }

      // Spectrum fill
      const binHz = nyq / dispBuf.length
      const grad  = ctx.createLinearGradient(0, 0, 0, ch)
      grad.addColorStop(0,    cc('#50b89e'))
      grad.addColorStop(0.55, cc('#50b89e66'))
      grad.addColorStop(1,    cc('#50b89e11'))
      ctx.fillStyle = grad; ctx.beginPath(); ctx.moveTo(0, ch)
      let firstFill = true
      for (let i = 1; i < dispBuf.length; i++) {
        const f = i * binHz; if (f < FMIN || f > FMAX) continue
        const x = freqToX(f, cw), y = dbToY(Math.max(DB_MIN, Math.min(DB_MAX, dispBuf[i])), ch)
        if (firstFill) { ctx.lineTo(x, y); firstFill = false } else ctx.lineTo(x, y)
      }
      ctx.lineTo(cw, ch); ctx.closePath(); ctx.fill()

      // Spectrum line
      ctx.strokeStyle = cc('#50b89e'); ctx.lineWidth = 1.5; ctx.beginPath()
      let first = true
      for (let i = 1; i < dispBuf.length; i++) {
        const f = i * binHz; if (f < FMIN || f > FMAX) continue
        const x = freqToX(f, cw), y = dbToY(Math.max(DB_MIN, Math.min(DB_MAX, dispBuf[i])), ch)
        if (first) { ctx.moveTo(x, y); first = false } else ctx.lineTo(x, y)
      }
      ctx.stroke()

      // Avg counter label
      if (avgMode && fftCount > 0) {
        ctx.fillStyle = cc('#50b89e99'); ctx.font = '9px Inter,ui-sans-serif,sans-serif'; ctx.textAlign = 'left'
        ctx.fillText(t('rec.canvas.avg', { n: fftCount }), 4, 12)
      }

      ctx.restore()
    }
    draw()
    return () => { ro.disconnect(); cancelAnimationFrame(rafRef.current) }
  }, [analyser, sampleRate, thresholdDb, showThreshold, avgMode, idleMessage, t, theme])

  return (
    <canvas ref={canvasRef}
      className="block w-full h-[44dvh] min-h-[280px] sm:h-[180px] sm:min-h-0 rounded border border-border" />
  )
}

// ── Client-side FFT (Cooley-Tukey, real input) ────────────────────────────────

function clientFFT(pcm: Float32Array, sr: number): { freqs: number[]; magnitudeDb: number[] } {
  let n = 1
  while (n * 2 <= Math.min(pcm.length, 65536)) n *= 2
  const re = new Float64Array(n), im = new Float64Array(n)
  for (let i = 0; i < n; i++) re[i] = pcm[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)))

  // Bit-reversal permutation
  let j = 0
  for (let i = 1; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { const tr = re[i]; re[i] = re[j]; re[j] = tr }
  }
  // Butterfly passes
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len
    const wRe = Math.cos(ang), wIm = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cRe = 1, cIm = 0
      for (let k = 0; k < len >> 1; k++) {
        const uRe = re[i+k], uIm = im[i+k]
        const vRe = re[i+k+(len>>1)]*cRe - im[i+k+(len>>1)]*cIm
        const vIm = re[i+k+(len>>1)]*cIm + im[i+k+(len>>1)]*cRe
        re[i+k] = uRe+vRe; im[i+k] = uIm+vIm
        re[i+k+(len>>1)] = uRe-vRe; im[i+k+(len>>1)] = uIm-vIm
        const nr = cRe*wRe - cIm*wIm; cIm = cRe*wIm + cIm*wRe; cRe = nr
      }
    }
  }
  const halfN = n >> 1
  const step = Math.max(1, Math.floor(halfN / 2048))
  const freqs: number[] = [], magnitudeDb: number[] = []
  for (let i = 1; i < halfN; i += step) {
    freqs.push(i * sr / n)
    magnitudeDb.push(20 * Math.log10(Math.sqrt(re[i]*re[i] + im[i]*im[i]) / (n/2) + 1e-12))
  }
  return { freqs, magnitudeDb }
}

// ── Static Waveform — full signal + playback cursor ───────────────────────────

function StaticWaveform({ pcm, sampleRate, playProgress }: {
  pcm: Float32Array; sampleRate: number; playProgress: number
}) {
  const theme = useTheme()   // redraw on a theme switch (#56)
  const canvasRef  = useRef<HTMLCanvasElement>(null)
  const wfCacheRef = useRef<ImageData | null>(null)

  // Draw waveform baseline when PCM changes
  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    const W = Math.round(canvas.offsetWidth * dpr) || 600
    const H = Math.round(canvas.offsetHeight * dpr) || 120
    canvas.width = W; canvas.height = H
    const ctx = canvas.getContext('2d')!; ctx.save(); ctx.scale(dpr, dpr)
    const cw = W/dpr, ch = H/dpr, midY = ch/2

    ctx.fillStyle = cc('#0f1923'); ctx.fillRect(0, 0, cw, ch)
    ctx.strokeStyle = cc('#1e2f40'); ctx.lineWidth = 0.5
    ctx.beginPath(); ctx.moveTo(0, midY); ctx.lineTo(cw, midY); ctx.stroke()

    const n = pcm.length
    ctx.strokeStyle = cc('#50b89e'); ctx.lineWidth = 1; ctx.beginPath()
    const clipX: number[] = []
    for (let i = 0; i < cw; i++) {
      const a = Math.floor((i / cw) * n)
      const b = Math.max(a + 1, Math.floor(((i + 1) / cw) * n))
      let lo = Infinity, hi = -Infinity
      for (let s = a; s < b && s < n; s++) { const v = pcm[s]; if (v < lo) lo = v; if (v > hi) hi = v }
      ctx.moveTo(i + 0.5, midY - hi * midY * 0.9)
      ctx.lineTo(i + 0.5, midY - lo * midY * 0.9 + 0.5)
      if (hi >= 0.999 || lo <= -0.999) clipX.push(i + 0.5)
    }
    ctx.stroke()
    ctx.strokeStyle = cc('#ed693b'); ctx.beginPath()
    for (const x of clipX) { ctx.moveTo(x, 0); ctx.lineTo(x, ch) }
    ctx.stroke()

    // Duration labels
    const dur = n / sampleRate
    ctx.fillStyle = cc('#6f8fa8'); ctx.font = '9px Inter,sans-serif'; ctx.textAlign = 'left'
    ctx.fillText(`0 s`, 3, ch - 4)
    ctx.textAlign = 'right'
    ctx.fillText(`${dur.toFixed(1)} s`, cw - 3, ch - 4)

    ctx.restore()
    wfCacheRef.current = ctx.getImageData(0, 0, W, H)
  }, [pcm, sampleRate, theme])

  // Draw cursor overlay on every playProgress tick
  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return
    const cache = wfCacheRef.current; if (!cache) return
    const dpr = window.devicePixelRatio || 1
    const ctx = canvas.getContext('2d')!
    ctx.putImageData(cache, 0, 0)
    if (playProgress > 0 && playProgress <= 1) {
      const W = canvas.width, H = canvas.height
      const x = playProgress * (W / dpr)
      ctx.save(); ctx.scale(dpr, dpr)
      ctx.strokeStyle = cc('#ed693b'); ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H/dpr); ctx.stroke()
      ctx.restore()
    }
  }, [playProgress, theme])

  return (
    <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '110px' }}
      className="rounded border border-border" />
  )
}

// ── Static Spectrum — FFT of full recording ───────────────────────────────────

function StaticSpectrum({ pcm, sampleRate }: { pcm: Float32Array; sampleRate: number }) {
  const theme = useTheme()   // redraw on a theme switch (#56)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return
    const { freqs, magnitudeDb } = clientFFT(pcm, sampleRate)

    const dpr = window.devicePixelRatio || 1
    const W = Math.round(canvas.offsetWidth * dpr) || 600
    const H = Math.round(canvas.offsetHeight * dpr) || 140
    canvas.width = W; canvas.height = H
    const ctx = canvas.getContext('2d')!; ctx.save(); ctx.scale(dpr, dpr)
    const cw = W/dpr, ch = H/dpr
    const DB_MIN = -90, DB_MAX = 0, PAD_L = 36, PAD_B = 18, PAD_T = 8, PAD_R = 8

    ctx.fillStyle = cc('#0f1923'); ctx.fillRect(0, 0, cw, ch)

    const freqToX = (f: number) => {
      const fMin = freqs[0] || 10, fMax = sampleRate / 2
      return PAD_L + (Math.log10(f / fMin) / Math.log10(fMax / fMin)) * (cw - PAD_L - PAD_R)
    }
    const dbToY = (db: number) => PAD_T + ((DB_MAX - db) / (DB_MAX - DB_MIN)) * (ch - PAD_T - PAD_B)

    // Grid lines + freq labels
    const GRID_HZ = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]
    ctx.strokeStyle = cc('#1e2d3d'); ctx.lineWidth = 0.5; ctx.font = '8px Inter,sans-serif'
    ctx.fillStyle = cc('#6f8fa8'); ctx.textAlign = 'center'
    for (const f of GRID_HZ) {
      if (f > sampleRate / 2) continue
      const x = freqToX(f)
      ctx.beginPath(); ctx.moveTo(x, PAD_T); ctx.lineTo(x, ch - PAD_B); ctx.stroke()
      ctx.fillText(f >= 1000 ? `${f/1000}k` : `${f}`, x, ch - PAD_B + 10)
    }
    // dB grid
    ctx.textAlign = 'right'
    for (const db of [-80, -60, -40, -20, 0]) {
      const y = dbToY(db)
      ctx.beginPath(); ctx.moveTo(PAD_L, y); ctx.lineTo(cw - PAD_R, y); ctx.stroke()
      ctx.fillText(`${db}`, PAD_L - 3, y + 3)
    }

    // Spectrum line
    ctx.strokeStyle = cc('#ed693b'); ctx.lineWidth = 1; ctx.beginPath()
    let first = true
    for (let i = 0; i < freqs.length; i++) {
      const x = freqToX(freqs[i])
      const y = dbToY(Math.max(DB_MIN, magnitudeDb[i]))
      if (first || x < PAD_L) { ctx.moveTo(x, y); first = false } else ctx.lineTo(x, y)
    }
    ctx.stroke()

    ctx.restore()
  }, [pcm, sampleRate, theme])

  return (
    <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '140px' }}
      className="rounded border border-border" />
  )
}

// ── Badges ────────────────────────────────────────────────────────────────────

/** One peak bar per channel (#148), from the worklet's level reports; red at full scale. */
function ChannelMeters({ n }: { n: number }) {
  const t = useT()
  const [peaks, setPeaks] = useState<number[]>(() => new Array(n).fill(0))
  useEffect(() => {
    let last = 0
    return levelBus.on((m) => {
      const now = performance.now()
      if (now - last < 100 || !m.peaks) return            // ten redraws a second are enough
      last = now
      setPeaks(m.peaks.slice(0, n))
    })
  }, [n])
  return (
    <div className="flex flex-col gap-1" data-testid="rec-channel-meters">
      {Array.from({ length: n }, (_, k) => {
        const p = peaks[k] ?? 0
        const db = p > 0 ? 20 * Math.log10(p) : -120
        const w = Math.max(0, Math.min(100, (db + 60) / 60 * 100))
        return (
          <div key={k} className="flex items-center gap-2 text-xs">
            <span className="w-16 shrink-0 whitespace-nowrap text-muted">{t('rec.live.channelN', { n: k + 1 })}</span>
            <div className="flex-1 h-2 bg-panel rounded overflow-hidden">
              <div className={`h-full ${p >= 0.999 ? 'bg-red-500' : db > -6 ? 'bg-amber' : 'bg-teal'}`} style={{ width: `${w}%` }} />
            </div>
            <span className="w-24 shrink-0 whitespace-nowrap text-right font-mono text-muted">{db > -120 ? `${db.toFixed(1)} dBFS` : '—'}</span>
          </div>
        )
      })}
    </div>
  )
}

function ClipIndicator({ clipping }: { clipping: boolean }) {
  return <div className={`px-2 py-0.5 rounded text-xs font-bold tracking-widest transition-colors ${clipping?'bg-orange text-dark':'bg-panel text-border'}`}>CLIP</div>
}
function WorkletBadge({ active }: { active: boolean }) {
  const t = useT()
  return <div title={active?'AudioWorklet PCM':t('rec.badge.fallback')} className={`px-2 py-0.5 rounded text-xs font-semibold ${active?'bg-teal/20 text-teal':'bg-panel text-muted'}`}>{active?'Worklet':'MediaRec'}</div>
}

// ── Main page ─────────────────────────────────────────────────────────────────

const MAX_SR = 96000

export default function RecordingPage({ active = true }: { active?: boolean }) {
  const { sessionId, addFiles, setCalibration: setFileCalibration } = useStore()
  const navigate = useNavigate()
  const t = useT()

  // Device / basic settings
  const [devices,      setDevices]      = useState<DeviceInfo[]>([])
  const [selectedDev,  setSelectedDev]  = useState<string>('default')
  const [sampleRate,   setSampleRate]   = useState<number>(48000)
  const [liveRate,     setLiveRate]     = useState<number | null>(null)   // the rate the device really runs at (iPhone: its own)
  const locale = useLang((s) => (s.lang === 'pt' ? 'pt-BR' : 'en-US'))
  const [chanMode,     setChanMode]     = useState<ChannelMode>('mono')
  const [nChan,        setNChan]        = useState<number>(2)             // channels asked for in 'multi' (#148)
  const [liveCh,       setLiveCh]       = useState<number>(1)             // channels the worklet keeps now
  const [viewCh,       setViewCh]       = useState<number>(0)             // channel drawn by the live views
  const [bitDepth,     setBitDepth]     = useState<16|32>(16)

  // Duration
  const [durMode,      setDurMode]      = useState<DurMode>('free')
  const [durSeconds,   setDurSeconds]   = useState<number>(30)

  // Averaging
  const [avgEnabled,   setAvgEnabled]   = useState<boolean>(false)
  const [avgTotal,     setAvgTotal]     = useState<number>(3)
  const [avgAutoAccept,setAvgAutoAccept]= useState<boolean>(false)
  const avgTakesRef    = useRef<Float32Array[][]>([])     // accumulated takes (channels of each)
  const avgSrRef       = useRef<number>(48000)
  const [avgCount,     setAvgCount]     = useState<number>(0)  // takes accepted so far

  // Capture mode
  const [captureMode,  setCaptureMode]  = useState<CaptureMode>('immediate')

  // Trigger settings
  const [trigThresh,   setTrigThresh]   = useState<number>(-30)
  const [trigEdge,     setTrigEdge]     = useState<TrigEdge>('rising')
  const [trigPreRoll,  setTrigPreRoll]  = useState<number>(1)
  const [trigHold,     setTrigHold]     = useState<number>(2)

  // Signal protection
  const [overloadOn,   setOverloadOn]   = useState<boolean>(false)
  const [overloadDb,   setOverloadDb]   = useState<number>(-6)
  const [silenceStop,  setSilenceStop]  = useState<boolean>(false)
  const [silenceDur,   setSilenceDur]   = useState<number>(2)

  // FFT display
  const [fftAvg,       setFftAvg]       = useState<boolean>(false)
  // On a phone one live chart shows at a time
  const [livePick,     setLivePick]     = useState<'wave'|'spec'|'gram'>('gram')

  // Recording state
  const [recState,     setRecState]     = useState<RecState>('idle')
  const [elapsed,      setElapsed]      = useState(0)
  const [clipping,     setClipping]     = useState(false)
  const [workletActive,setWorkletActive]= useState(false)
  const [analyser,     setAnalyser]     = useState<AnalyserNode|null>(null)

  // Recordings
  const [recordings,   setRecordings]   = useState<Recording[]>([])
  const [settingsOpen, setSettingsOpen] = useState(true)
  const [pendingRec,   setPendingRec]   = useState<Recording|null>(null)
  const [playingId,    setPlayingId]    = useState<string|null>(null)
  const [playVolume,   setPlayVolume]   = useState<number>(0.8)
  const [playMuted,    setPlayMuted]    = useState<boolean>(false)
  const [sendingId,    setSendingId]    = useState<string|null>(null)
  const [deleteConfId, setDeleteConfId] = useState<string|null>(null)
  const [recName,      setRecName]      = useState('')

  // Calibration of the selected microphone (kept in this browser) and its dialog
  const [cal,          setCal]          = useState<MicCalibration | null>(null)
  const [wizardCh,     setWizardCh]     = useState<number | null>(null)   // channel being calibrated
  const [chanCals,     setChanCals]     = useState<(MicCalibration | null)[]>([])   // channels 2..N (index = channel)
  const chanCalsRef    = useRef<(MicCalibration | null)[]>([])
  const viewChRef      = useRef<number>(0)
  const splitRef       = useRef<{ split: ChannelSplitterNode; an: AnalyserNode; ch: number } | null>(null)

  // Audio refs
  const streamRef      = useRef<MediaStream|null>(null)
  const audioCtxRef    = useRef<AudioContext|null>(null)
  const workletNodeRef = useRef<AudioWorkletNode|null>(null)
  const pcmChunksRef   = useRef<Float32Array[][]>([])      // blocks, each with one array per channel
  const mediaChunksRef = useRef<Blob[]>([])
  const mediaRecRef    = useRef<MediaRecorder|null>(null)

  // Waveform display buffer (circular, 3s at max SR)
  const waveBufRef     = useRef<Float32Array>(new Float32Array(3 * MAX_SR))
  const wavePosRef     = useRef<number>(0)

  // Static waveform/spectrum for reviewing + accepted recordings
  const pendingPcmRef      = useRef<{ pcm: Float32Array; sr: number; chans: Float32Array[] } | null>(null)   // chans: as recorded (not scaled)
  const [selectedRecId,    setSelectedRecId]    = useState<string | null>(null)
  const [selectedPcm,      setSelectedPcm]      = useState<{ pcm: Float32Array; sr: number } | null>(null)
  const [selectedPcmLoading, setSelectedPcmLoading] = useState(false)
  const [playProgress,     setPlayProgress]     = useState(0)
  const playRafRef         = useRef<number>(0)

  // Timer refs
  const timerRef       = useRef<ReturnType<typeof setInterval>|null>(null)
  const maxDurRef      = useRef<ReturnType<typeof setTimeout>|null>(null)
  const trigPollRef    = useRef<ReturnType<typeof setInterval>|null>(null)
  const clipTimerRef   = useRef<ReturnType<typeof setTimeout>|null>(null)
  const silPollRef     = useRef<ReturnType<typeof setInterval>|null>(null)

  // Stable refs for closures
  const audioElRef     = useRef<HTMLAudioElement|null>(null)
  const startTimeRef   = useRef<number>(0)
  const recNameRef     = useRef<string>('')
  const recStateRef    = useRef<RecState>('idle')
  const overloadOnRef  = useRef<boolean>(false)
  const overloadDbRef  = useRef<number>(-6)
  const selectedDevRef = useRef<string>('default')
  const captureModeRef = useRef<CaptureMode>('immediate')
  const calRef         = useRef<MicCalibration | null>(null)
  const finalizedRef   = useRef<boolean>(false)                    // a take is turned into a recording once
  const stopFallbackRef = useRef<ReturnType<typeof setTimeout>|null>(null)
  const workletEvents  = useRef<{ stopped: (m: any) => void; triggered: (m: any) => void }>({ stopped: () => {}, triggered: () => {} })

  useEffect(() => { recNameRef.current   = recName },     [recName])
  useEffect(() => { recStateRef.current  = recState },    [recState])
  useEffect(() => { overloadOnRef.current= overloadOn },  [overloadOn])
  useEffect(() => { overloadDbRef.current= overloadDb },  [overloadDb])
  useEffect(() => { selectedDevRef.current = selectedDev }, [selectedDev])
  useEffect(() => { captureModeRef.current = captureMode }, [captureMode])
  // While monitoring, the worklet sends no samples (only levels), so the live waveform is fed from the analyser: its
  // last fftSize samples, read once per fftSize. A display only: a block may be repeated or skipped by a few samples.
  useEffect(() => {
    if (!analyser || !(['armed', 'waiting'].includes(recState) || (recState === 'recording' && !workletActive))) return
    const buf = new Float32Array(analyser.fftSize)
    const ms = Math.max(20, (analyser.fftSize / analyser.context.sampleRate) * 1000)
    const id = setInterval(() => {
      analyser.getFloatTimeDomainData(buf)
      const cap = waveBufRef.current.length
      for (let i = 0; i < buf.length; i++) { waveBufRef.current[wavePosRef.current % cap] = buf[i]; wavePosRef.current++ }
    }, ms)
    return () => clearInterval(id)
  }, [analyser, recState, workletActive])

  // The live views follow the channel chosen (#148): the splitter feeds the analyser from that channel
  useEffect(() => {
    viewChRef.current = viewCh
    const r = splitRef.current
    if (!r) return
    const ch = Math.min(viewCh, liveCh - 1)
    if (ch === r.ch) return
    try { r.split.disconnect(r.an, r.ch); r.split.connect(r.an, ch); r.ch = ch } catch { /* the stream has closed */ }
    wavePosRef.current = 0
    waveBufRef.current.fill(0)
  }, [viewCh, liveCh])

  // The calibration belongs to the selected microphone
  const devKeys = micDeviceKeys(devices, selectedDev)
  const devKeysText = devKeys.join('|')
  useEffect(() => {
    const c = getCalibration(devKeys)
    setCal(c); calRef.current = c
    const others = [null, ...Array.from({ length: MAX_REC_CHANNELS - 1 }, (_, i) => getCalibration(channelKeys(devKeys, i + 1)))]
    setChanCals(others); chanCalsRef.current = others
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devKeysText])

  // ── Takes kept in this browser ──────────────────────────────────────────────
  // Accepted recordings are saved in IndexedDB, so leaving the page or reloading does not lose them.
  useEffect(() => {
    let alive = true
    loadTakes().then(stored => {
      if (!alive || !stored.length) return
      setRecordings(prev => {
        const have = new Set(prev.map(r => r.id))
        const restored = stored.filter(t => !have.has(t.id)).map(t => ({ ...t, url: URL.createObjectURL(t.blob) }))
        return [...restored, ...prev]
      })
    })
    return () => { alive = false }
  }, [])

  // Warn before closing the tab or reloading with a take that has not been kept yet
  const hasUnsaved = ['waiting', 'recording', 'busy', 'reviewing'].includes(recState) || avgCount > 0 || !!pendingRec
  // the sign-in dialog will not leave the page while there is one (#381)
  useEffect(() => { useStore.getState().setDaqUnsaved(hasUnsaved) }, [hasUnsaved])
  useEffect(() => {
    if (!hasUnsaved) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsaved])

  // The page stays mounted while the user visits other pages (see Layout): stop playback when hidden
  useEffect(() => {
    if (!active) { audioElRef.current?.pause(); setPlayingId(null) }
  }, [active])

  // Tell the rest of the app whether the microphone is in use (the navigation shows a dot)
  useEffect(() => {
    useStore.getState().setDaqState(recState === 'recording' ? 'recording' : ['armed', 'waiting'].includes(recState) ? 'monitoring' : 'idle')
  }, [recState])
  useEffect(() => () => useStore.getState().setDaqState('idle'), [])

  // Settings fold away once the microphone is open and come back when it closes
  useEffect(() => {
    if (recState === 'armed') setSettingsOpen(false)
    if (recState === 'idle') setSettingsOpen(true)
  }, [recState])

  // ── Play-cursor RAF loop ────────────────────────────────────────────────────
  useEffect(() => {
    if (!playingId) { setPlayProgress(0); return }
    const tick = () => {
      const el = audioElRef.current
      if (el && el.duration > 0) setPlayProgress(el.currentTime / el.duration)
      playRafRef.current = requestAnimationFrame(tick)
    }
    playRafRef.current = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(playRafRef.current); setPlayProgress(0) }
  }, [playingId])

  // ── Clip latch ──────────────────────────────────────────────────────────────

  const handleClip = useCallback(() => {
    setClipping(true)
    if (clipTimerRef.current) clearTimeout(clipTimerRef.current)
    clipTimerRef.current = setTimeout(() => setClipping(false), 2000)
  }, [])

  // ── Enumerate devices ───────────────────────────────────────────────────────

  // Listing devices needs no permission (names stay blank until it is granted), so
  // opening the page never triggers the browser's microphone prompt.
  const listDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return
    const all = await navigator.mediaDevices.enumerateDevices()
    const inputs = all.filter(d=>d.kind==='audioinput')
      .map((d,i)=>({ deviceId: d.deviceId, label: d.label||`Microphone ${i+1}` }))
    setDevices(inputs)
    if (inputs.length>0 && !inputs.find(d=>d.deviceId===selectedDevRef.current))
      setSelectedDev(inputs[0].deviceId)
  }, [])

  // Explicit user action (Refresh button): ask for access so the device names can be read.
  const refreshDevices = useCallback(async () => {
    try {
      const tmp = await navigator.mediaDevices.getUserMedia({ audio: true })
      tmp.getTracks().forEach(t=>t.stop())
      await listDevices()
    } catch (e: any) {
      toast.error(e?.name === 'NotAllowedError'
        ? tr('rec.toast.micBlocked')
        : tr('rec.toast.micListFail', { msg: e?.message ?? e }))   // the browser's own reason for the microphone
    }
  }, [listDevices])

  useEffect(() => { listDevices().catch(() => {}) }, [listDevices])

  // ── Cleanup ─────────────────────────────────────────────────────────────────

  useEffect(() => () => {
    stopStream(); clearAllTimers()
    recordings.forEach(r=>URL.revokeObjectURL(r.url))
    if (pendingRec) URL.revokeObjectURL(pendingRec.url)
  }, [])

  const clearAllTimers = () => {
    if (timerRef.current)    { clearInterval(timerRef.current);  timerRef.current    = null }
    if (maxDurRef.current)   { clearTimeout(maxDurRef.current);  maxDurRef.current   = null }
    if (trigPollRef.current) { clearInterval(trigPollRef.current); trigPollRef.current = null }
    if (clipTimerRef.current){ clearTimeout(clipTimerRef.current); clipTimerRef.current = null }
    if (silPollRef.current)  { clearInterval(silPollRef.current); silPollRef.current  = null }
  }

  // ── Stream helpers ───────────────────────────────────────────────────────────

  const stopStream = () => {
    workletNodeRef.current?.port.postMessage({ type: 'stop' })
    workletNodeRef.current?.disconnect()
    workletNodeRef.current = null
    streamRef.current?.getTracks().forEach(t=>t.stop())
    streamRef.current = null
    audioCtxRef.current?.close()
    audioCtxRef.current = null
    splitRef.current = null
    setAnalyser(null); setWorkletActive(false)
  }

  // ── Arm stream ───────────────────────────────────────────────────────────────

  const armStream = async () => {
    // iPhone / iPad (any browser there is WebKit): the AudioContext is made and resumed now, inside the tap, before the
    // permission is awaited, or it stays suspended and nothing is captured (#104). Elsewhere it is made here too.
    const apple = isAppleMobile({ userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints })
    if (!canAskMic(navigator.mediaDevices, window.isSecureContext)) {
      logEvent('error', 'recording: this browser gives the page no access to the microphone')
      toast.error(tr(apple ? 'rec.mic.noApiIos' : 'rec.mic.noApi'))
      return
    }
    let ctx: AudioContext
    try { ctx = new AudioContext(contextOptions(apple, sampleRate)) }
    catch { ctx = new AudioContext() }              // a rate the browser refuses: its own
    const resumed = ctx.resume().catch(() => {})     // started inside the tap; awaited below
    setRecState('armed')
    wavePosRef.current = 0
    logEvent('info', `recording: opening the microphone (${apple ? 'iPhone/iPad, WebKit' : 'browser'}; asked ${sampleRate} Hz, context ${ctx.sampleRate} Hz)`)
    try {
      // Build constraints with progressive fallback for mobile compatibility.
      // - Use { ideal } (not { exact }) for deviceId: exact fails on 'default' and
      //   on browsers that enumerate device IDs differently (iOS Safari, Android).
      // - Some mobile browsers reject sampleRate/channelCount constraints entirely,
      //   so on failure we retry with bare { audio: true }.
      const audioConstraints: MediaTrackConstraints = {
        deviceId:         selectedDev && selectedDev !== 'default' ? { ideal: selectedDev } : undefined,
        sampleRate:       { ideal: sampleRate },
        channelCount:     { ideal: chanMode === 'mono' ? 1 : chanMode === 'mix' ? 2 : nChan },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl:  false,
      }
      if (apple) delete audioConstraints.sampleRate     // the hardware rate; asking for another one can give silence
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints })
      } catch (e: any) {
        if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') throw e
        // Retry with minimal constraints (mobile fallback)
        stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      }
      streamRef.current = stream
      listDevices().catch(() => {})   // permission is granted now: device names become readable
      audioCtxRef.current = ctx
      await Promise.race([resumed, new Promise((r) => setTimeout(r, 1500))])
      if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1500))])
      if (ctx.state !== 'running') {
        logEvent('warn', `recording: the audio context is ${ctx.state} after the permission`)
        toast.error(tr('rec.mic.suspended'))
        stopStream(); setRecState('idle')
        return
      }
      setLiveRate(ctx.sampleRate)
      if (ctx.sampleRate !== sampleRate) toast.info(tr('rec.mic.rate', { khz: (ctx.sampleRate / 1000).toLocaleString(locale, { maximumFractionDigits: 1 }) }))
      const track = stream.getAudioTracks()[0]
      logEvent('info', `recording: microphone open (${track?.label || 'no name'}; ${ctx.sampleRate} Hz; ${track?.getSettings?.().channelCount ?? '?'} channel(s))`)
      const src  = ctx.createMediaStreamSource(stream)
      const node = ctx.createAnalyser(); node.fftSize = FFT_SIZE
      const nW = workletChannels(chanMode, nChan)
      if (nW > 1) {
        // every channel apart (#148): the live views draw one of them, through a splitter
        const got = track?.getSettings?.().channelCount
        if (got && got < nW) {
          logEvent('warn', `recording: asked for ${nW} channels, the device gives ${got}`)
          toast.info(tr('rec.mic.fewerChannels', { asked: nW, got }))
        }
        const split = ctx.createChannelSplitter(nW)
        src.connect(split)
        const ch = Math.min(viewChRef.current, nW - 1)
        split.connect(node, ch)
        splitRef.current = { split, an: node, ch }
      } else {
        src.connect(node)
        splitRef.current = null
      }
      setLiveCh(nW)
      setAnalyser(node)

      let useWorklet = false
      try {
        await ctx.audioWorklet.addModule(RECORDER_WORKLET_URL)
        const wn = new AudioWorkletNode(ctx, 'recorder-processor', {
          processorOptions: { preRollSec: trigPreRoll, channels: nW },
          channelCount: nW, channelCountMode: 'explicit', channelInterpretation: nW > 1 ? 'discrete' : 'speakers',
        })
        src.connect(wn)
        workletNodeRef.current = wn

        wn.port.onmessage = (e) => {
          const msg = e.data
          if (msg.type === 'chunk') {
            const block = [new Float32Array(msg.data), ...((msg.more ?? []) as ArrayBuffer[]).map((b) => new Float32Array(b))]
            pcmChunksRef.current.push(block)
            const chunk = block[Math.min(viewChRef.current, block.length - 1)]
            // Feed waveform display ring buffer
            const cap = waveBufRef.current.length
            for (let i=0;i<chunk.length;i++) {
              waveBufRef.current[wavePosRef.current % cap] = chunk[i]
              wavePosRef.current++
            }
          } else if (msg.type === 'level') {
            levelBus.emit(msg)
            // While recording the worklet says how many samples it has kept: the clock follows the audio, not a timer
            if (msg.recording && recStateRef.current === 'recording') {
              setElapsed(Math.floor(msg.recorded / (audioCtxRef.current?.sampleRate ?? sampleRate)))
            }
            if (msg.peak >= 1.0) handleClip()
            if (overloadOnRef.current && recStateRef.current === 'recording') {
              const thresh = dbToLinear(overloadDbRef.current)
              if (msg.peak >= thresh) {
                toast.error(tr('rec.toast.overload', { db: (20*Math.log10(msg.peak)).toFixed(1) }))
                discardCurrentRecording()
              }
            }
          } else if (msg.type === 'stopped') {
            workletEvents.current.stopped(msg)
          } else if (msg.type === 'triggered') {
            workletEvents.current.triggered(msg)
          }
        }
        useWorklet = true
      } catch { /* AudioWorklet unavailable */ }
      setWorkletActive(useWorklet)
      if (!useWorklet) logEvent('warn', 'recording: AudioWorklet unavailable, using MediaRecorder')
    } catch (e: any) {
      logEvent('error', `recording: cannot open the microphone: ${e?.name ?? ''} ${e?.message ?? e}`)
      toast.error(tr(micErrorKey(e?.name, apple), { msg: e?.message ?? String(e) }))
      if (audioCtxRef.current !== ctx) ctx.close().catch(() => {})
      stopStream(); setRecState('idle')
    }
  }

  // ── Start recording ───────────────────────────────────────────────────────────

  // With the AudioWorklet the take is controlled where the samples are, so its length and its stops are
  // exact. These are what it is told: the length in samples and the runs of quiet that end a take.
  const maxSamplesFor = (sr: number) => (durMode === 'fixed' && durSeconds > 0 ? Math.round(durSeconds * sr) : 0)
  const stopRules = (sr: number) => (
    silenceStop ? [{ thresh: dbToLinear(-50), samples: Math.round(silenceDur * sr), reason: 'silence' }] : []
  )

  const startRecording = () => {
    startTimeRef.current = Date.now()
    pcmChunksRef.current = []; mediaChunksRef.current = []
    finalizedRef.current = false
    setElapsed(0); setRecState('recording')

    if (workletNodeRef.current) {
      // Starts from this moment (no audio from before the button), for exactly the length asked
      const sr = audioCtxRef.current?.sampleRate ?? sampleRate
      workletNodeRef.current.port.postMessage({ type: 'start', preRoll: false, maxSamples: maxSamplesFor(sr), rules: stopRules(sr) })
      return
    } else {
      const stream = streamRef.current!
      const mimeType = ['audio/webm;codecs=pcm','audio/webm','audio/ogg','audio/mp4']
        .find(m=>MediaRecorder.isTypeSupported(m)) ?? ''
      const rec = new MediaRecorder(stream, mimeType?{mimeType}:{})
      rec.ondataavailable = e => { if(e.data.size>0) mediaChunksRef.current.push(e.data) }
      rec.onstop = finalizeMediaRecorder
      mediaRecRef.current = rec; rec.start(100)
    }

    timerRef.current = setInterval(() => setElapsed(Math.floor((Date.now()-startTimeRef.current)/1000)), 500)

    // Fixed duration timer
    if (durMode === 'fixed' && durSeconds > 0) {
      maxDurRef.current = setTimeout(() => {
        toast.info(tr('rec.toast.durReached', { time: fmtTime(durSeconds) }))
        stopRecording()
      }, durSeconds*1000)
    }

    // Silence-stop poll (any mode)
    if (silenceStop) startSilencePoll()
  }

  const stopRecording = () => {
    if (timerRef.current)  { clearInterval(timerRef.current);  timerRef.current  = null }
    if (maxDurRef.current) { clearTimeout(maxDurRef.current);  maxDurRef.current = null }
    if (trigPollRef.current){ clearInterval(trigPollRef.current); trigPollRef.current = null }
    if (silPollRef.current) { clearInterval(silPollRef.current); silPollRef.current = null }
    setRecState('busy')
    if (workletNodeRef.current) {
      // The worklet answers 'stopped' right behind its last chunk; if it never does, use what has arrived
      workletNodeRef.current.port.postMessage({ type: 'stop' })
      stopFallbackRef.current = setTimeout(() => { void finalizeWorklet() }, 1500)
    } else if (mediaRecRef.current?.state === 'recording') {
      mediaRecRef.current.stop()
    } else {
      // The capture was cut (device lost, stream closed): keep what was recorded so far instead of hanging in 'busy'
      void finalizeWorklet()
    }
  }

  const discardCurrentRecording = () => {
    if (timerRef.current)  { clearInterval(timerRef.current);  timerRef.current  = null }
    if (maxDurRef.current) { clearTimeout(maxDurRef.current);  maxDurRef.current = null }
    if (silPollRef.current) { clearInterval(silPollRef.current); silPollRef.current = null }
    workletNodeRef.current?.port.postMessage({ type: 'stop' })
    pcmChunksRef.current = []
    stopStream(); setRecState('idle')
  }

  // ── Silence-stop poll ─────────────────────────────────────────────────────────

  const startSilencePoll = () => {
    const threshLin = dbToLinear(-50) // fixed silence threshold
    let silSince = 0
    silPollRef.current = setInterval(() => {
      if (recStateRef.current !== 'recording') { clearInterval(silPollRef.current!); silPollRef.current=null; return }
      const an = analyser
      if (!an) return
      const b = new Float32Array(an.fftSize); an.getFloatTimeDomainData(b)
      let pk=0; for(let i=0;i<b.length;i++){const v=Math.abs(b[i]);if(v>pk)pk=v}
      if (pk < threshLin) { silSince += 100; if (silSince >= silenceDur*1000) { toast.info(tr('rec.toast.silenceStop', { sec: silenceDur })); stopRecording() } }
      else silSince = 0
    }, 100)
  }

  // ── Finalize: Worklet path ────────────────────────────────────────────────────

  const finalizeWorklet = async () => {
    if (stopFallbackRef.current) { clearTimeout(stopFallbackRef.current); stopFallbackRef.current = null }
    if (finalizedRef.current) return
    finalizedRef.current = true
    const chans = joinChunks(pcmChunksRef.current)
    const totalLen = chans[0]?.length ?? 0
    if (totalLen === 0) {
      // nothing reached the page: say so instead of going back to the start in silence
      logEvent('warn', `recording: no audio captured (context ${audioCtxRef.current?.state ?? 'closed'})`)
      toast.error(tr('rec.mic.nothing'))
      stopStream(); setRecState('idle'); return
    }
    const sr = audioCtxRef.current?.sampleRate ?? sampleRate
    buildRecording(chans, sr)
  }

  // ── Finalize: MediaRecorder fallback ──────────────────────────────────────────

  const finalizeMediaRecorder = async () => {
    if (!mediaChunksRef.current.length) {
      logEvent('warn', 'recording: MediaRecorder gave no data')
      toast.error(tr('rec.mic.nothing')); stopStream(); setRecState('idle'); return
    }
    const blob = new Blob(mediaChunksRef.current, { type: mediaChunksRef.current[0]?.type??'audio/webm' })
    try {
      const ab = await blob.arrayBuffer()
      const ctx = new AudioContext(); const decoded = await ctx.decodeAudioData(ab); await ctx.close()
      const len = decoded.length, sr = decoded.sampleRate, nCh = decoded.numberOfChannels
      let chans: Float32Array[]
      if (chanMode === 'multi') chans = Array.from({ length: Math.min(nCh, workletChannels('multi', nChan)) }, (_, k) => new Float32Array(decoded.getChannelData(k)))
      else if (nCh===1 || chanMode === 'mono') chans = [decoded.getChannelData(0)]
      else { const L=decoded.getChannelData(0),R=decoded.getChannelData(1); const pcm=new Float32Array(len); for(let i=0;i<len;i++) pcm[i]=(L[i]+R[i])/2; chans = [pcm] }
      buildRecording(chans, sr)
    } catch(e:any) { toast.error(tr('rec.toast.encodeFail', { msg: messageOf(e) })); stopStream(); setRecState('idle') }
  }

  // ── Build recording object → reviewing state ──────────────────────────────────

  // The calibration of each channel, baked into one full scale for the file (see utils/multichannel.ts)
  const channelCals = (n: number) => [calRef.current?.calibrationPa ?? null,
    ...Array.from({ length: n - 1 }, (_, k) => chanCalsRef.current[k + 1]?.calibrationPa ?? null)]

  const buildRecording = (chans: Float32Array[], sr: number, opts: { name?: string; mode?: string } = {}) => {
    const n = chans.length
    const baked = bakeCalibration(chans, channelCals(n))
    const shown = Math.min(viewChRef.current, n - 1)
    pendingPcmRef.current = { pcm: baked.chans[shown], sr, chans }  // the take as recorded, for the average; one channel to draw
    const wavBuf  = encodeWav(baked.chans, sr, bitDepth)
    const wavBlob = new Blob([wavBuf], { type:'audio/wav' })
    const url     = URL.createObjectURL(wavBlob)
    const durSec  = Math.round(chans[0].length / sr)       // counted in samples, not by the clock
    const rawName = recNameRef.current.trim()
    const name    = opts.name ?? (rawName ? `${rawName}.wav` : `Recording_${new Date().toISOString().slice(0,19).replace(/[T:]/g,'-')}.wav`)
    const devLabel = devices.find(d=>d.deviceId===selectedDevRef.current)?.label ?? selectedDevRef.current
    const unc = uncalibratedChannels(n, channelCals(n))
    if (unc.length) logEvent('info', `recording: channel(s) ${unc.map((k) => k + 1).join(', ')} not calibrated, kept on the digital scale`)
    const sensors = Array.from({ length: n }, (_, k) => {
      const c = k === 0 ? calRef.current : chanCalsRef.current[k]
      const sensor = sensorOfMic(c?.calibrationPa, c?.sensor)
      return sensor ? [{ channel: k, sensor }] : []
    }).flat()
    const rec: Recording = {
      ...(sensors.length ? { sensors } : {}),
      id: crypto.randomUUID(), name, blob: wavBlob, durationSec: durSec, url,
      bitDepth, sr, device: devLabel, capturedAt: new Date().toISOString(),
      mode: opts.mode ?? captureModeRef.current, calibrationPa: baked.calibrationPa, channels: n,
    }
    setPendingRec(rec)
    stopStream()
    setRecState('reviewing')
  }

  // ── Accept / Decline ─────────────────────────────────────────────────────────

  // ── Average PCM stacks ─────────────────────────────────────────────────────

  const buildAveragedRecording = (takes: Float32Array[][], sr: number, name: string) => {
    buildRecording(averageTakes(takes), sr, { name, mode: `${takes.length}-take average` })
  }

  // Add a take to the list and keep a copy of it in this browser
  const keepTake = (rec: Recording) => {
    setRecordings(prev => [...prev, rec])
    saveTake({
      id: rec.id, name: rec.name, blob: rec.blob, durationSec: rec.durationSec, bitDepth: rec.bitDepth,
      sr: rec.sr, device: rec.device, capturedAt: rec.capturedAt, mode: rec.mode, calibrationPa: rec.calibrationPa ?? null,
      channels: rec.channels ?? 1, ...(rec.sensors ? { sensors: rec.sensors } : {}),
    }).then(ok => {
      if (!ok) toast.info(tr('rec.toast.keepFail'))
    })
  }

  const acceptRecording = () => {
    if (!pendingRec) return

    // If this is the final averaged result, save it directly
    if (pendingRec.mode.includes('average') && avgTakesRef.current.length === 0) {
      keepTake(pendingRec)
      setPendingRec(null); pendingPcmRef.current = null; setRecName(''); setRecState('idle')
      toast.success(tr('rec.toast.saved', { name: pendingRec.name }))
      return
    }

    if (avgEnabled) {
      // Store this take's PCM
      if (pendingPcmRef.current) {
        avgTakesRef.current.push(pendingPcmRef.current.chans.map((c) => new Float32Array(c)))
        avgSrRef.current = pendingPcmRef.current.sr
      }
      const newCount = avgTakesRef.current.length
      setAvgCount(newCount)
      URL.revokeObjectURL(pendingRec.url)
      setPendingRec(null); pendingPcmRef.current = null

      if (newCount >= avgTotal) {
        // All takes collected — compute average
        toast.info(tr('rec.toast.collected', { n: avgTotal }))
        const takes = avgTakesRef.current.slice()
        const sr    = avgSrRef.current
        const rawName = recNameRef.current.trim()
        const name = rawName
          ? `${rawName}_avg${avgTotal}.wav`
          : `Recording_avg${avgTotal}_${new Date().toISOString().slice(0,19).replace(/[T:]/g,'-')}.wav`
        avgTakesRef.current = []; setAvgCount(0)
        buildAveragedRecording(takes, sr, name)
        return
      }

      // More takes needed
      toast.success(tr('rec.toast.takeAccepted', { n: newCount, total: avgTotal }))
      setRecState('idle')
      if (avgAutoAccept) {
        // Automatically start next take
        setTimeout(() => armStream(), 300)
      }
    } else {
      keepTake(pendingRec)
      setPendingRec(null); pendingPcmRef.current = null; setRecName(''); setRecState('idle')
      toast.success(tr('rec.toast.saved', { name: pendingRec.name }))
    }
  }

  const declineRecording = () => {
    if (pendingRec) URL.revokeObjectURL(pendingRec.url)
    setPendingRec(null); pendingPcmRef.current = null; setRecName(''); setRecState('idle')
    toast.info(tr('rec.toast.takeDiscarded'))
  }

  const cancelAveraging = () => {
    avgTakesRef.current = []; setAvgCount(0)
    toast.info(tr('rec.toast.avgCancelled'))
  }

  // ── Select recording for waveform/spectrum view ──────────────────────────────

  const selectRecording = async (rec: Recording) => {
    if (selectedRecId === rec.id) { setSelectedRecId(null); setSelectedPcm(null); return }
    setSelectedRecId(rec.id); setSelectedPcm(null); setSelectedPcmLoading(true)
    try {
      const ab = await rec.blob.arrayBuffer()
      const ctx = new AudioContext(); const decoded = await ctx.decodeAudioData(ab); await ctx.close()
      const raw = decoded.getChannelData(Math.min(viewChRef.current, decoded.numberOfChannels - 1))
      setSelectedPcm({ pcm: new Float32Array(raw), sr: decoded.sampleRate })
    } catch { toast.error(tr('rec.toast.decodeFail')) }
    finally { setSelectedPcmLoading(false) }
  }

  // ── Level trigger ─────────────────────────────────────────────────────────────

  const startWaiting = () => {
    if (!analyser) return
    setRecState('waiting')
    const node = workletNodeRef.current
    if (node) {
      // The worklet watches the level itself and starts the take on the very block that crosses the threshold,
      // with exactly the pre-roll asked for in front of it
      const sr = audioCtxRef.current?.sampleRate ?? sampleRate
      const thresh = dbToLinear(trigThresh)
      pcmChunksRef.current = []; finalizedRef.current = false
      node.port.postMessage({ type: 'config', preRollSec: trigPreRoll })
      node.port.postMessage({
        type: 'trigger', thresh, edge: trigEdge, maxSamples: maxSamplesFor(sr),
        rules: [...stopRules(sr), { thresh, samples: Math.round(trigHold * sr), reason: 'hold' }],
      })
      return
    }
    const threshLin = dbToLinear(trigThresh)
    let wasAbove = false; let holdSince = 0

    trigPollRef.current = setInterval(() => {
      if (recStateRef.current === 'recording') return
      const b = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(b)
      let pk=0; for(let i=0;i<b.length;i++){const v=Math.abs(b[i]);if(v>pk)pk=v}

      if (recStateRef.current === 'waiting') {
        const fired = trigEdge==='rising'
          ? (pk >= threshLin && !wasAbove)
          : (pk < threshLin && wasAbove)
        wasAbove = pk >= threshLin
        if (fired) {
          clearInterval(trigPollRef.current!); trigPollRef.current=null
          toast.info(tr('rec.toast.triggerFired'))
          startRecording()
          // Hold detector
          trigPollRef.current = setInterval(() => {
            const b2=new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(b2)
            let pk2=0; for(let i=0;i<b2.length;i++){const v=Math.abs(b2[i]);if(v>pk2)pk2=v}
            if (pk2<threshLin){holdSince+=100;if(holdSince>=trigHold*1000){clearInterval(trigPollRef.current!);trigPollRef.current=null;toast.info(tr('rec.toast.holdStop', { sec: trigHold }));stopRecording()}}
            else holdSince=0
          }, 100)
        }
      }
    }, 50)
  }

  const cancelWaiting = () => {
    workletNodeRef.current?.port.postMessage({ type: 'trigger-cancel' })
    if (trigPollRef.current){clearInterval(trigPollRef.current);trigPollRef.current=null}
    stopStream(); setRecState('idle')
  }

  // ── Export CSV ───────────────────────────────────────────────────────────────

  const exportCSV = async (rec: Recording) => {
    try {
      const ab  = await rec.blob.arrayBuffer()
      const ctx = new AudioContext(); const decoded = await ctx.decodeAudioData(ab); await ctx.close()
      const nCh = decoded.numberOfChannels
      const chs = Array.from({ length: nCh }, (_, k) => decoded.getChannelData(k))
      const pcm = chs[0], sr = decoded.sampleRate
      const MAX_PTS = 500_000
      const step = Math.max(1, Math.floor(pcm.length/MAX_PTS))
      const lines: string[] = [
        `# ${tr('rec.csv.header')}`,
        ...(await provenanceLines([], { app: tr('rec.csv.app'), date: tr('rec.csv.exported'), libs: tr('rec.csv.libs') })),
        `# ${tr('rec.csv.name')}: ${rec.name}`,
        `# ${tr('rec.csv.device')}: ${rec.device}`,
        `# ${tr('rec.csv.captured')}: ${rec.capturedAt}`,
        `# ${tr('rec.csv.mode')}: ${rec.mode}`,
        `# ${tr('rec.csv.sampleRate')}: ${sr} Hz`,
        `# ${tr('rec.csv.bitDepth')}: ${rec.bitDepth}`,
        `# ${tr('rec.csv.duration')}: ${rec.durationSec} s`,
        ...(rec.sensors ?? []).map((u) => `# ${nCh > 1 ? tr('rec.live.channelN', { n: u.channel + 1 }) + ' · ' : ''}${sensorLine(u.sensor, sensorWords())}`),
        `# ${tr('rec.csv.samples')}: ${pcm.length}`,
        rec.calibrationPa
          ? `# ${tr('rec.csv.calibration')}: ${tr('rec.csv.calYes', { pa: rec.calibrationPa.toPrecision(6), sens: sensitivityFromPa(rec.calibrationPa).toFixed(3) })}`
          : `# ${tr('rec.csv.calibration')}: ${tr('rec.csv.calNo')}`,
        step>1 ? `# ${tr('rec.csv.decimated', { step, rows: Math.ceil(pcm.length/step) })}` : '',
        nCh > 1 ? `# ${tr('rec.csv.channels')}: ${nCh}` : '',
        nCh > 1 ? [tr('rec.csv.time'), ...chs.map((_, k) => tr('rec.csv.channelCol', { n: k + 1 }))].join(',') : tr('rec.csv.columns'),
      ].filter(Boolean)
      for (let i=0; i<pcm.length; i+=step) lines.push(`${(i/sr).toFixed(6)},${chs.map((c) => c[i].toFixed(8)).join(',')}`)
      const blob = new Blob([lines.join('\n')], { type:'text/csv' })
      const url  = URL.createObjectURL(blob)
      const a    = document.createElement('a'); a.href=url; a.download=rec.name.replace('.wav','.csv'); a.click()
      URL.revokeObjectURL(url)
    } catch(e:any) { toast.error(tr('rec.toast.csvFail', { msg: messageOf(e) })) }
  }

  // ── Playback ─────────────────────────────────────────────────────────────────

  const togglePlay = (rec: Recording) => {
    if (playingId===rec.id) { audioElRef.current?.pause(); setPlayingId(null) }
    else {
      audioElRef.current?.pause()
      const el = new Audio(rec.url)
      el.volume = playMuted ? 0 : playVolume
      el.onended = () => setPlayingId(null); el.play()
      audioElRef.current = el; setPlayingId(rec.id)
    }
  }

  useEffect(() => {
    if (audioElRef.current) audioElRef.current.volume = playMuted ? 0 : playVolume
  }, [playVolume, playMuted])

  // ── Send / download / delete ──────────────────────────────────────────────────

  const sendToPostProcessing = async (rec: Recording) => {
    setSendingId(rec.id)
    try {
      const uploaded = await uploadFiles(sessionId, [new File([rec.blob], rec.name, {type:'audio/wav'})])
      addFiles(uploaded)
      // A take recorded with a calibrated microphone arrives calibrated
      let note = ''
      const hand = uploaded[0] ? handoffCalibration(rec.calibrationPa, useStore.getState().calibrateNew) : null
      if (hand && uploaded[0]) {
        try {
          await apiSetCalibration(sessionId, uploaded[0].audio_id, hand.sensitivityMvPa, hand.fsVoltage)
          setFileCalibration(uploaded[0].audio_id, hand.sensitivityMvPa, hand.fsVoltage)     // the voltage goes to the store too, not only to the server
          // the sensors behind it (#401): the take's own, or the one of the calibration for files added later
          const later = useStore.getState().calibrateNew
          const many = (rec.channels ?? 1) > 1
          const uses: SensorUse[] = rec.calibrationPa
            ? (rec.sensors ?? []).map((u) => ({ sensor: u.sensor, file: { ...hand }, ...(many ? { channel: u.channel } : {}) }))
            : useOfChoice(later?.sensor ?? null, hand.sensitivityMvPa, hand.fsVoltage)
          if (uses.length) useStore.getState().setSensorUses(uploaded[0].audio_id, uses)
          note = tr('rec.toast.calibNote', { sens: hand.sensitivityMvPa.toFixed(1) })
        } catch (e: any) { toast.error(tr('rec.toast.calibFail', { msg: messageOf(e) })) }
      }
      toast.success(tr('rec.toast.sent', { name: rec.name, note })); navigate('/post-processing')
    } catch(e:any) { toast.error(tr('rec.toast.sendFail', { msg: messageOf(e) })) }
    finally { setSendingId(null) }
  }

  const downloadRecording = (rec: Recording) => {
    const a=document.createElement('a'); a.href=rec.url; a.download=rec.name; a.click()
  }

  const deleteRecording = (id: string) => {
    setRecordings(prev => { const r=prev.find(x=>x.id===id); if(r) URL.revokeObjectURL(r.url); return prev.filter(x=>x.id!==id) })
    setDeleteConfId(null)
    void deleteTake(id)
    if (playingId===id) { audioElRef.current?.pause(); setPlayingId(null) }
  }

  // What the worklet reports: a take that ended by itself (time, silence or hold), or a trigger that fired
  workletEvents.current = {
    stopped: (m) => {
      if (finalizedRef.current) return                                        // this take is already being kept
      if (!['recording', 'busy'].includes(recStateRef.current)) return       // discarded or cancelled meanwhile
      if (m.reason === 'duration') toast.info(tr('rec.toast.durReached', { time: fmtTime(durSeconds) }))
      else if (m.reason === 'silence') toast.info(tr('rec.toast.silenceStop', { sec: silenceDur }))
      else if (m.reason === 'hold') toast.info(tr('rec.toast.holdStop', { sec: trigHold }))
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null }
      setRecState('busy')
      void finalizeWorklet()
    },
    triggered: () => {
      toast.info(tr('rec.toast.triggerFired'))
      finalizedRef.current = false
      startTimeRef.current = Date.now()
      setElapsed(0); setRecState('recording')
    },
  }

  // ── Derived state ─────────────────────────────────────────────────────────────

  const isActive    = ['armed','waiting','recording'].includes(recState)
  const isRecording = recState === 'recording'
  const isArmed     = recState === 'armed'
  // a calibration can be measured while monitoring (#148): the dialog then uses the stream that is open
  const calLocked   = ['waiting','recording','busy'].includes(recState)
  const isWaiting   = recState === 'waiting'
  const isBusy      = recState === 'busy'
  const isReviewing = recState === 'reviewing'

  // Countdown logic: if fixed duration, show remaining time
  const displayTime = durMode==='fixed' && isRecording
    ? Math.max(0, durSeconds - elapsed)
    : elapsed
  const isCountdown = durMode==='fixed' && isRecording

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col lg:flex-row flex-1 overflow-y-auto lg:overflow-hidden text-fg">

      {/* ── Graphics column ── */}
      <section aria-label={t('rec.section')} className="order-1 lg:order-2 flex flex-col flex-1 min-w-0 lg:overflow-y-auto">

      {/* ── Transport bar: Record, Stop, time and level stay in reach while the column scrolls ── */}
      <div className="sticky top-0 z-20 px-4 py-2 bg-dark/95 backdrop-blur border-b border-border flex flex-col gap-1.5">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2 shrink-0">
            {recState==='idle' && (
              <button onClick={armStream}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded bg-teal/20 text-teal text-sm font-medium hover:bg-teal/30 transition-colors">
                <Mic size={14}/> {t('rec.transport.monitor')}
              </button>
            )}
            {isArmed && captureMode==='immediate' && (<>
              <button onClick={startRecording}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded bg-orange text-dark text-sm font-medium hover:bg-orange/80 transition-colors">
                <span className="w-2.5 h-2.5 rounded-full bg-white"/> {t('rec.transport.record')}
              </button>
              <button onClick={()=>{stopStream();setRecState('idle')}}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-panel border border-field text-muted text-sm hover:text-fg transition-colors">
                {t('rec.transport.cancel')}
              </button>
            </>)}
            {isArmed && captureMode==='triggered' && (<>
              <button onClick={startWaiting}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded bg-amber/20 text-amber text-sm font-medium hover:bg-amber/30 transition-colors">
                <Zap size={14}/> {t('rec.transport.watch')}
              </button>
              <button onClick={()=>{stopStream();setRecState('idle')}}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-panel border border-field text-muted text-sm hover:text-fg transition-colors">
                {t('rec.transport.cancel')}
              </button>
            </>)}
            {isWaiting && (
              <button onClick={cancelWaiting}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-panel border border-amber/40 text-amber text-sm hover:bg-amber/10 transition-colors">
                <Square size={13} fill="currentColor"/> {t('rec.transport.cancel')}
              </button>
            )}
            {isRecording && (
              <button onClick={stopRecording}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded bg-panel border border-field text-fg text-sm font-medium hover:bg-orange/20 hover:border-orange/50 transition-colors">
                <Square size={13} fill="currentColor"/> {t('rec.transport.stop')}
              </button>
            )}
            {isBusy && (
              <div className="flex items-center gap-2 text-sm text-muted">
                <RefreshCw size={13} className="animate-spin"/> {t('rec.transport.encoding')}
              </div>
            )}
            {isReviewing && pendingRec && (<>
              <button onClick={acceptRecording}
                className="btn btn-primary">
                <CheckCircle size={14}/> {t('rec.transport.accept')}
              </button>
              <button onClick={declineRecording}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-panel border border-orange/40 text-orange text-sm font-medium hover:bg-orange/10 transition-colors">
                <XCircle size={14}/> {t('rec.transport.discard')}
              </button>
            </>)}
          </div>

          {isRecording && (
            <div className="flex items-center gap-2 shrink-0">
              <span className="w-2 h-2 rounded-full bg-orange animate-pulse"/>
              <span className="text-sm font-mono text-orange">{fmtTime(displayTime)}</span>
              {isCountdown && <span className="text-xs text-muted">{t('rec.transport.remaining')}</span>}
              {!isCountdown && durMode==='fixed' && <span className="text-xs text-muted">/ {fmtTime(durSeconds)}</span>}
            </div>
          )}

          <div className="flex items-center gap-2 flex-1 min-w-[200px]">
            <span className="eyebrow shrink-0">{t('rec.transport.level')}</span>
            <div className="flex-1"><VUMeter analyser={analyser} onClip={handleClip} height={48}/></div>
            <ClipIndicator clipping={clipping}/>
            <WorkletBadge active={workletActive}/>
          </div>
        </div>
        {analyser && liveCh > 1 && <ChannelMeters n={liveCh} />}
        {analyser && (
          <SplMeter calibrationPa={cal?.calibrationPa ?? null} workletActive={workletActive} recording={isRecording} />
        )}
        {isRecording && durMode==='fixed' && (
          <div className="h-1 bg-panel rounded overflow-hidden">
            <div className="h-full bg-orange transition-all" style={{width:`${Math.min(100,(elapsed/durSeconds)*100)}%`}}/>
          </div>
        )}
      </div>


        <div className="flex flex-col gap-4 p-4">
      {/* ── Live plots: always on screen, idle until the microphone opens ── */}
      <div className="bg-surface border border-border rounded-xl p-4 flex flex-col gap-3">
        <div className="seg seg-fill sm:!hidden" role="group" aria-label={t('rec.pick.label')}>
          {(['wave','spec','gram'] as const).map(k => (
            <button key={k} type="button" aria-pressed={livePick===k} onClick={()=>setLivePick(k)}>{t(`rec.pick.${k}`)}</button>
          ))}
        </div>
        <div className={`${livePick==='wave'?'flex':'hidden sm:flex'} flex-col gap-1`}>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="eyebrow">{t('rec.live.waveform')}</span>
            {chanMode === 'multi' && (
              <label className="flex items-center gap-1.5 text-xs text-muted">
                {t('rec.live.channel')}
                <select value={viewCh} onChange={(e) => setViewCh(Number(e.target.value))} data-testid="rec-view-ch"
                  className="bg-panel border border-field rounded px-1.5 py-0.5 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal">
                  {Array.from({ length: nChan }, (_, k) => <option key={k} value={k}>{k + 1}</option>)}
                </select>
              </label>
            )}
          </div>
          <LiveWaveform bufRef={waveBufRef} posRef={wavePosRef} sampleRate={liveRate ?? sampleRate}
            idleMessage={isActive ? undefined : t('rec.live.idle')}/>
        </div>
        <div className={`${livePick==='spec'?'flex':'hidden sm:flex'} flex-col gap-1`}>
          <div className="flex items-center gap-3">
            <span className="eyebrow">{t('rec.live.spectrum')}</span>
            <label className="flex items-center gap-1 text-xs cursor-pointer select-none">
              <input type="checkbox" checked={fftAvg} onChange={e=>setFftAvg(e.target.checked)} className="accent-teal w-3 h-3"/>
              <span className="text-muted">{t('rec.live.average')}</span>
            </label>
          </div>
          <LiveSpectrum analyser={analyser} sampleRate={liveRate ?? sampleRate}
            thresholdDb={captureMode==='triggered'?trigThresh:undefined}
            showThreshold={captureMode==='triggered'&&(isWaiting||isArmed)}
            avgMode={fftAvg}
            idleMessage={isActive ? undefined : t('rec.live.idle')}/>
        </div>
        <div className={`${livePick==='gram'?'flex':'hidden sm:flex'} flex-col gap-1`}>
          <span className="eyebrow">{t('rec.gram.live')}</span>
          <LiveSpectrogram analyser={analyser} sampleRate={liveRate ?? sampleRate} recording={isRecording}
            calibrationPa={(viewCh === 0 ? cal : chanCals[viewCh])?.calibrationPa ?? null}
            idleMessage={isActive ? undefined : t('rec.live.idle')}/>
        </div>

        {/* Waiting indicator */}
        {isWaiting && (
          <div className="flex items-center gap-2 p-2 rounded bg-amber/10 border border-amber/30">
            <span className="w-2 h-2 rounded-full bg-amber animate-pulse shrink-0"/>
            <span className="text-sm text-amber">
              {t('rec.live.waiting', { edge: trigEdge==='rising'?'↑':'↓', db: trigThresh })}
            </span>
            <span className="text-xs text-muted ml-auto">{t('rec.live.preRoll', { sec: trigPreRoll })}</span>
          </div>
        )}

        {/* Recording name (while armed or recording) */}
        {(isArmed||isRecording) && (
          <input type="text" placeholder={t('rec.live.namePlaceholder')}
            value={recName} onChange={e=>setRecName(e.target.value)}
            className="bg-panel border border-field rounded px-2 py-1.5 text-sm text-fg placeholder-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal"/>
        )}
      </div>

      {/* ── Accept / Decline gate ── */}
      {isReviewing && pendingRec && (
        <div className="bg-surface border border-teal/30 rounded-lg p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-teal uppercase tracking-wider">
              {avgEnabled && !pendingRec.mode.includes('average')
                ? t('rec.review.take', { n: avgCount + 1, total: avgTotal })
                : pendingRec.mode.includes('average')
                  ? t('rec.review.averaged', { total: avgTotal })
                  : t('rec.review.single')}
            </span>
          </div>
          <div className="flex items-center gap-3 bg-panel rounded px-3 py-2 border border-border">
            <button onClick={()=>togglePlay(pendingRec)}
              className="text-muted hover:text-fg transition-colors shrink-0">
              {playingId===pendingRec.id?<Pause size={14}/>:<Play size={14}/>}
            </button>
            <div className="flex flex-col flex-1 min-w-0">
              <span className="text-sm truncate">{pendingRec.name}</span>
              <span className="text-xs text-muted">
                {fmtTime(pendingRec.durationSec)} · {t('rec.list.bits', { n: pendingRec.bitDepth })} · {(pendingRec.sr/1000).toFixed(1)} kHz{(pendingRec.channels ?? 1) > 1 ? ' · ' + t('rec.list.channels', { n: pendingRec.channels ?? 1 }) : ''} · {pendingRec.device}{pendingRec.calibrationPa ? ' · ' + t('rec.list.calibrated') : ''}
              </span>
            </div>
          </div>
          {/* Full-signal waveform with playback cursor */}
          {pendingPcmRef.current && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted uppercase tracking-wider">{t('rec.review.waveform')}</span>
              <StaticWaveform
                pcm={pendingPcmRef.current.pcm}
                sampleRate={pendingPcmRef.current.sr}
                playProgress={playingId === pendingRec.id ? playProgress : 0}
              />
            </div>
          )}
          {/* Spectrum */}
          {pendingPcmRef.current && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted uppercase tracking-wider">{t('rec.review.spectrum')}</span>
              <StaticSpectrum pcm={pendingPcmRef.current.pcm} sampleRate={pendingPcmRef.current.sr} />
            </div>
          )}
          {pendingPcmRef.current && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted uppercase tracking-wider">{t('rec.gram.title')}</span>
              <StaticSpectrogram pcm={pendingPcmRef.current.pcm} sampleRate={pendingPcmRef.current.sr}
                calibrationPa={pendingRec.calibrationPa}
                playProgress={playingId === pendingRec.id ? playProgress : 0} />
            </div>
          )}
          <div className="flex gap-2">
            <button onClick={acceptRecording}
              className="btn btn-primary">
              <CheckCircle size={14}/> {t('rec.transport.accept')}
            </button>
            <button onClick={declineRecording}
              className="flex items-center gap-1.5 px-4 py-2 rounded bg-panel border border-orange/40 text-orange text-sm font-medium hover:bg-orange/10 transition-colors">
              <XCircle size={14}/> {t('rec.transport.discard')}
            </button>
          </div>
        </div>
      )}

      {/* ── Recordings list ── */}
      {recordings.length > 0 && (
        <div className="bg-surface border border-border rounded-lg p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between mb-1">
            <span className="eyebrow">{t('rec.list.title', { n: recordings.length })}<span className="ml-2 normal-case font-normal tracking-normal text-muted/70">{t('rec.list.kept')}</span></span>
            <div className="flex items-center gap-1.5">
              <button onClick={()=>setPlayMuted(m=>!m)} title={t('aur.ab.mute')} aria-label={t('aur.ab.mute')} aria-pressed={playMuted} className="text-muted hover:text-fg transition-colors">
                {playMuted?<VolumeX size={13}/>:<Volume2 size={13}/>}
              </button>
              <input type="range" min={0} max={1} step={0.01} value={playMuted?0:playVolume}
                onChange={e=>{setPlayVolume(Number(e.target.value));setPlayMuted(false)}}
                aria-label={t('aur.ab.volume')} title={t('aur.ab.volume')}
                className="w-16 h-1 cursor-pointer" style={{accentColor:'rgb(var(--c-teal))'}}/>
            </div>
          </div>
          {recordings.map(rec=>(
            <div key={rec.id} className={`flex flex-col bg-panel rounded border overflow-hidden transition-colors ${selectedRecId===rec.id?'border-teal/40':'border-border'}`}>
              <div className="flex items-center gap-2 px-3 py-2">
                <button onClick={()=>togglePlay(rec)}
                  className="text-muted hover:text-fg transition-colors shrink-0"
                  title={playingId===rec.id?t('rec.list.pause'):t('rec.list.play')}>
                  {playingId===rec.id?<Pause size={14}/>:<Play size={14}/>}
                </button>
                {/* Clicking the name row toggles waveform/spectrum expand */}
                <div className="flex flex-col min-w-0 flex-1 cursor-pointer select-none"
                  onClick={()=>selectRecording(rec)} title={t('rec.list.view')}>
                  <span className="text-sm truncate">{rec.name}</span>
                  <span className="text-xs text-muted truncate">
                    {fmtTime(rec.durationSec)} · {t('rec.list.bits', { n: rec.bitDepth })} · {(rec.sr/1000).toFixed(1)} kHz{(rec.channels ?? 1) > 1 ? ' · ' + t('rec.list.channels', { n: rec.channels ?? 1 }) : ''} · {rec.device}{rec.calibrationPa ? ' · ' + t('rec.list.calibrated') : ''}
                  </span>
                </div>

                {/* Download WAV */}
                <button aria-label={t('rec.list.downloadWav')} onClick={()=>downloadRecording(rec)} title={t('rec.list.downloadWav')}
                  className="text-muted hover:text-fg transition-colors shrink-0 p-1 rounded hover:bg-panel">
                  <Download size={13}/>
                </button>

                {/* Export CSV */}
                <button onClick={()=>exportCSV(rec)} title={t('rec.list.exportCsv')}
                  className="text-muted hover:text-teal transition-colors shrink-0 px-1.5 py-1 rounded hover:bg-teal/10 text-xs font-medium">
                  CSV
                </button>

                {/* Send */}
                <button onClick={()=>sendToPostProcessing(rec)} disabled={sendingId===rec.id}
                  title={t('rec.list.send')}
                  className="flex items-center gap-1 text-xs text-teal hover:text-fg disabled:opacity-50 transition-colors shrink-0 px-2 py-1 rounded hover:bg-teal/20">
                  {sendingId===rec.id?<RefreshCw size={12} className="animate-spin"/>:<><Send size={12}/><ChevronRight size={10}/></>}
                </button>

                {/* Delete with confirm */}
                {deleteConfId===rec.id ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <AlertTriangle size={11} className="text-orange"/>
                    <span className="text-xs text-orange">{t('rec.list.confirmDelete')}</span>
                    <button onClick={()=>deleteRecording(rec.id)} className="text-xs text-orange hover:text-fg px-1">{t('rec.list.yes')}</button>
                    <button onClick={()=>setDeleteConfId(null)} className="text-xs text-muted hover:text-fg px-1">{t('rec.list.no')}</button>
                  </div>
                ) : (
                  <button aria-label={t('rec.list.delete')} onClick={()=>setDeleteConfId(rec.id)} title={t('rec.list.delete')}
                    className="text-muted hover:text-orange transition-colors shrink-0">
                    <Trash2 size={13}/>
                  </button>
                )}
              </div>

              {/* Expanded waveform + spectrum panel */}
              {selectedRecId === rec.id && (
                <div className="px-3 pb-3 flex flex-col gap-2 border-t border-border/50">
                  {selectedPcmLoading && (
                    <div className="flex items-center gap-2 py-2 text-xs text-muted">
                      <RefreshCw size={11} className="animate-spin"/> {t('rec.list.decoding')}
                    </div>
                  )}
                  {selectedPcm && !selectedPcmLoading && (<>
                    <div className="flex flex-col gap-1 pt-2">
                      <span className="text-xs text-muted uppercase tracking-wider">{t('rec.review.waveform')}</span>
                      <StaticWaveform
                        pcm={selectedPcm.pcm}
                        sampleRate={selectedPcm.sr}
                        playProgress={playingId === rec.id ? playProgress : 0}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-xs text-muted uppercase tracking-wider">{t('rec.review.spectrum')}</span>
                      <StaticSpectrum pcm={selectedPcm.pcm} sampleRate={selectedPcm.sr} />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-xs text-muted uppercase tracking-wider">{t('rec.gram.title')}</span>
                      <StaticSpectrogram pcm={selectedPcm.pcm} sampleRate={selectedPcm.sr}
                        calibrationPa={rec.calibrationPa}
                        playProgress={playingId === rec.id ? playProgress : 0} />
                    </div>
                  </>)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Help */}
      <HowFold>
        <strong className="text-fg">{t('rec.help.workflow')}</strong> {t('rec.help.flow1')} <strong className="text-teal">{t('rec.transport.accept')}</strong> {t('rec.help.flow2')} <strong className="text-orange">{t('rec.transport.discard')}</strong> {t('rec.help.flow3')}
        {' '}{t('rec.help.badge1')} <span className="text-teal font-semibold">Worklet</span> {t('rec.help.badge2')}
        <br/><br/>
        <strong className="text-fg">{t('rec.help.protection')}</strong> {t('rec.help.protectionText')}
        <br/><br/>
        <strong className="text-fg">{t('rec.help.trigger')}</strong> {t('rec.help.triggerText')}
        <br/><br/>
        <strong className="text-fg">{t('rec.help.calibration')}</strong> {t('rec.help.calibrationText')}
      </HowFold>
        </div>
      </section>

      {/* ── Settings column ── */}
      <aside className="order-2 lg:order-1 shrink-0 lg:w-80 lg:border-r border-border p-4 lg:overflow-y-auto flex flex-col">
        <h1 className="sr-only">{t('rec.title')}</h1>
      {/* ── Device + Settings (fold away while the microphone is open) ── */}
      <div className="bg-surface border border-border rounded-lg lg:bg-transparent lg:border-0 lg:rounded-none">
        <button type="button" onClick={() => setSettingsOpen(o => !o)} aria-expanded={settingsOpen}
          className="flex w-full items-center gap-2 px-4 py-2.5 text-left lg:px-1 lg:pt-0 lg:pointer-events-none">
          <ChevronRight size={14} className={`shrink-0 text-muted transition-transform lg:hidden ${settingsOpen ? 'rotate-90' : ''}`}/>
          <span className="eyebrow shrink-0">{t('rec.settings.title')}</span>
          <span className="text-xs text-muted truncate lg:hidden">
            {(sampleRate/1000).toFixed(1)} kHz · {chanMode==='mono'?t('rec.settings.mono'):chanMode==='mix'?t('rec.settings.stereoMono'):t('rec.settings.multiN', { n: nChan })} · {t('rec.list.bits', { n: bitDepth })} · {captureMode==='immediate'?t('rec.settings.immediate'):t('rec.settings.levelTrigger')}{durMode==='fixed'?` · ${durSeconds} s`:''}{avgEnabled?` · ${t('rec.settings.avgSummary', { n: avgTotal })}`:''}
          </span>
        </button>
      <div className={`px-4 pb-4 lg:px-1 flex-col gap-4 ${settingsOpen ? 'flex' : 'hidden'} lg:flex`}>
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted">{t('rec.settings.inputDevice')}</span>
          <button onClick={refreshDevices} className="flex items-center gap-1 text-xs text-muted hover:text-fg transition-colors">
            <RefreshCw size={11}/> {t('rec.settings.refresh')}
          </button>
        </div>

        <select value={selectedDev} onChange={e=>setSelectedDev(e.target.value)} disabled={isActive}
          className="w-full bg-panel border border-field rounded px-2 py-1.5 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal disabled:opacity-50">
          {devices.length===0 && <option value="default">{t('rec.settings.defaultMic')}</option>}
          {devices.map(d=><option key={d.deviceId} value={d.deviceId} title={d.label}>{d.label}</option>)}
        </select>

        {/* Row 1: SR / Channels / Bit depth */}
        <div className="flex gap-2 flex-wrap">
          <div className="flex flex-col gap-1 flex-1 min-w-24">
            <label htmlFor="da-sr" className="text-xs text-muted">{t('rec.settings.sampleRate')}</label>
            <select id="da-sr" value={sampleRate} onChange={e=>setSampleRate(Number(e.target.value))} disabled={isActive}
              className="bg-panel border border-field rounded px-2 py-1.5 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal disabled:opacity-50">
              <option value={44100}>44 100 Hz</option>
              <option value={48000}>48 000 Hz</option>
              <option value={96000}>96 000 Hz</option>
            </select>
          </div>
          <div className="flex flex-col gap-1 flex-1 min-w-24">
            <label htmlFor="da-ch" className="text-xs text-muted">{t('rec.settings.channels')}</label>
            <select id="da-ch" value={chanMode === 'multi' ? `m${nChan}` : chanMode} data-testid="rec-channels"
              onChange={e=>{ const v = e.target.value; if (v.startsWith('m')) { setChanMode('multi'); setNChan(Number(v.slice(1))) } else { setChanMode(v as ChannelMode); setViewCh(0) } }} disabled={isActive}
              className="bg-panel border border-field rounded px-2 py-1.5 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal disabled:opacity-50">
              <option value="mono">{t('rec.settings.mono')}</option>
              <option value="mix">{t('rec.settings.stereoMono')}</option>
              {[2, 3, 4, 6, 8].map((n) => <option key={n} value={`m${n}`}>{t('rec.settings.multiN', { n })}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1 flex-1 min-w-24">
            <label htmlFor="da-bits" className="text-xs text-muted">{t('rec.settings.bitDepth')}</label>
            <select id="da-bits" value={bitDepth} onChange={e=>setBitDepth(Number(e.target.value) as 16|32)} disabled={isActive}
              className="bg-panel border border-field rounded px-2 py-1.5 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal disabled:opacity-50">
              <option value={16}>{t('rec.settings.pcm16')}</option>
              <option value={32}>{t('rec.settings.float32')}</option>
            </select>
          </div>
        </div>

        {/* Duration */}
        <div className="flex gap-2 items-end flex-wrap">
          <div className="flex flex-col gap-1">
            <span id="da-durmode" className="text-xs text-muted flex items-center gap-1"><Timer size={10}/> {t('rec.settings.duration')}</span>
            <div role="group" aria-labelledby="da-durmode" className="flex gap-1 p-0.5 bg-panel rounded border border-border">
              {(['free','fixed'] as DurMode[]).map(m=>(
                <button key={m} onClick={()=>setDurMode(m)} disabled={isRecording}
                  className={`px-3 py-1 rounded text-xs font-medium transition-colors disabled:opacity-50 ${durMode===m?'bg-teal/20 text-teal':'text-muted hover:text-fg'}`}>
                  {m==='free'?t('rec.settings.free'):t('rec.settings.fixed')}
                </button>
              ))}
            </div>
          </div>
          {durMode==='fixed' && (
            <div className="flex flex-col gap-1">
              <label htmlFor="da-dur" className="text-xs text-muted">{t('rec.settings.durationS')}</label>
              <input id="da-dur" type="number" min={1} max={3600} step={1} value={durSeconds}
                onChange={e=>setDurSeconds(Math.max(1,Number(e.target.value)))} disabled={isRecording}
                className="w-24 bg-panel border border-field rounded px-2 py-1.5 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal disabled:opacity-50" />
            </div>
          )}
        </div>

        {/* Capture mode toggle */}
        <div className="flex gap-1 p-1 bg-panel rounded border border-border">
          {(['immediate','triggered'] as CaptureMode[]).map(m=>(
            <button key={m} onClick={()=>setCaptureMode(m)} disabled={isActive}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded text-xs font-medium transition-colors disabled:opacity-50 ${captureMode===m?'bg-teal/20 text-teal':'text-muted hover:text-fg'}`}>
              {m==='immediate'?<><Radio size={11}/> {t('rec.settings.immediate')}</>:<><Zap size={11}/> {t('rec.settings.levelTrigger')}</>}
            </button>
          ))}
        </div>

        {/* Trigger settings */}
        {captureMode==='triggered' && (
          <div className="flex flex-col gap-2 p-3 bg-panel/50 rounded">
            <span className="text-xs font-semibold text-muted">{t('rec.settings.trigger')}</span>
            <div className="flex gap-3 flex-wrap">
              <div className="flex flex-col gap-1 flex-1 min-w-32">
                <label htmlFor="da-thresh" className="text-xs text-muted">{t('rec.settings.threshold')} <span className="text-amber">{trigThresh} dBFS</span></label>
                <input id="da-thresh" type="range" min={-80} max={0} step={1} value={trigThresh}
                  onChange={e=>setTrigThresh(Number(e.target.value))} disabled={isWaiting||isRecording} className="accent-amber"/>
              </div>
              <div className="flex flex-col gap-1 flex-1 min-w-32">
                <label htmlFor="da-preroll" className="text-xs text-muted">{t('rec.settings.preRoll')} <span className="text-teal">{trigPreRoll} s</span></label>
                <input id="da-preroll" type="range" min={0} max={5} step={0.5} value={trigPreRoll}
                  onChange={e=>setTrigPreRoll(Number(e.target.value))} disabled={isWaiting||isRecording} className="accent-teal"/>
              </div>
              <div className="flex flex-col gap-1 flex-1 min-w-32">
                <label htmlFor="da-hold" className="text-xs text-muted">{t('rec.settings.hold')} <span className="text-muted">{trigHold} s</span></label>
                <input id="da-hold" type="range" min={0.5} max={10} step={0.5} value={trigHold}
                  onChange={e=>setTrigHold(Number(e.target.value))} disabled={isWaiting||isRecording} className="accent-border"/>
              </div>
            </div>
            <div role="group" aria-labelledby="da-edge" className="flex gap-1">
              <span id="da-edge" className="text-xs text-muted">{t('rec.settings.edge')}</span>
              {(['rising','falling'] as TrigEdge[]).map(e=>(
                <button key={e} onClick={()=>setTrigEdge(e)} disabled={isWaiting||isRecording}
                  className={`px-2 py-0.5 rounded text-xs transition-colors disabled:opacity-50 ${trigEdge===e?'bg-amber/20 text-amber':'text-muted hover:text-fg'}`}>
                  {e==='rising'?t('rec.settings.rising'):t('rec.settings.falling')}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Averaging */}
        <div className="flex flex-col gap-2 p-3 bg-panel/50 rounded">
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
              <input type="checkbox" checked={avgEnabled} onChange={e=>setAvgEnabled(e.target.checked)} disabled={isActive}
                className="accent-teal w-3 h-3"/>
              <span className="text-muted font-semibold">{t('rec.settings.averaging')}</span>
            </label>
            {avgEnabled && avgCount > 0 && (
              <span className="ml-auto text-xs font-semibold text-teal">
                {t('rec.settings.takes', { a: avgCount, b: avgTotal })}
              </span>
            )}
          </div>
          {avgEnabled && (
            <div className="flex gap-3 flex-wrap items-end">
              <div className="flex flex-col gap-1">
                <label htmlFor="da-takes" className="text-xs text-muted">{t('rec.settings.numTakes')}</label>
                <input id="da-takes" type="number" min={2} max={99} step={1} value={avgTotal}
                  onChange={e=>setAvgTotal(Math.max(2,Number(e.target.value)))} disabled={isActive||avgCount>0}
                  className="w-20 bg-panel border border-field rounded px-2 py-1.5 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal disabled:opacity-50"/>
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer select-none mb-1.5">
                <input type="checkbox" checked={avgAutoAccept} onChange={e=>setAvgAutoAccept(e.target.checked)} disabled={isActive}
                  className="accent-teal w-3 h-3"/>
                <span className="text-muted">{t('rec.settings.autoNext')}</span>
              </label>
              {avgCount > 0 && (
                <button onClick={cancelAveraging}
                  className="px-2 py-1 text-xs text-orange border border-orange/30 rounded hover:bg-orange/10 transition-colors mb-1.5">
                  {t('rec.settings.cancelSession')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Microphone calibration */}
        <div className="flex flex-col gap-2 p-3 bg-panel/50 rounded">
          <span className="eyebrow">{t('rec.cal.title')}</span>
          {Array.from({ length: chanMode === 'multi' ? nChan : 1 }, (_, k) => {
            // one row per channel (#148); channel 1 is the microphone's own calibration, as before
            const c = k === 0 ? cal : chanCals[k] ?? null
            const label = chanMode === 'multi' ? <span className="basis-full whitespace-nowrap text-fg-soft font-medium">{t('rec.live.channelN', { n: k + 1 })}</span> : null
            const drop = () => {
              if (k === 0) { removeCalibration(devKeys); setCal(null); calRef.current = null; return }
              removeCalibration(channelKeys(devKeys, k))
              const next = chanCalsRef.current.slice(); next[k] = null
              setChanCals(next); chanCalsRef.current = next
            }
            return c ? (
              <div key={k} className="flex items-center gap-2 flex-wrap text-xs" data-testid={`rec-cal-row-${k + 1}`}>
                {label}
                <CheckCircle size={13} className="text-teal shrink-0"/>
                <span className="text-fg">
                  {c.sensitivityMvPa.toFixed(2)} mV/Pa
                  <span className="text-muted">
                    {c.source === 'calibrator' ? t('rec.cal.calibrator', { level: c.levelDb ?? '?', freq: c.freqHz ? Math.round(c.freqHz) : '?' }) : t('rec.cal.typed')}
                    {' · '}{new Date(c.at).toLocaleDateString()}
                    {sensorOfMic(c.calibrationPa, c.sensor) ? ` · ${c.sensor!.name}` : ''}
                  </span>
                </span>
                <button onClick={()=>setWizardCh(k)} disabled={calLocked}
                  className="px-2 py-0.5 rounded border border-border text-muted hover:text-fg disabled:opacity-50 transition-colors">{t('rec.cal.recalibrate')}</button>
                <button onClick={drop} disabled={calLocked}
                  className="px-2 py-0.5 rounded text-muted hover:text-orange disabled:opacity-50 transition-colors">{t('rec.cal.remove')}</button>
              </div>
            ) : (
              <div key={k} className="flex items-center gap-2 flex-wrap text-xs" data-testid={`rec-cal-row-${k + 1}`}>
                {label}
                <span className="text-muted inline-flex items-center gap-1.5">{t('rec.cal.noneShort')}{k === 0 && <InfoTip label={t('rec.cal.title')} testId="rec-cal-help">{t('rec.cal.none')}</InfoTip>}</span>
                <button onClick={()=>setWizardCh(k)} disabled={calLocked} data-testid={`rec-cal-btn-${k + 1}`}
                  className="px-3 py-1 rounded bg-teal/20 text-teal font-medium hover:bg-teal/30 disabled:opacity-50 transition-colors">{t('rec.cal.calibrate')}</button>
              </div>
            )
          })}
          {chanMode === 'multi' && <p className="text-xs text-muted inline-flex items-center gap-1.5">{t('rec.cal.multiNote')}<InfoTip label={t('rec.cal.title')}>{t('rec.cal.multiHelp')}</InfoTip></p>}
        </div>

        {/* Signal protection */}
        <div className="flex flex-col gap-2 p-3 bg-panel/50 rounded">
          <span className="eyebrow">{t('rec.protect.title')}</span>
          <div className="flex gap-4 flex-wrap">
            <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
              <input type="checkbox" checked={overloadOn} onChange={e=>setOverloadOn(e.target.checked)} disabled={isRecording}
                className="accent-orange w-3 h-3"/>
              <span className="text-muted">{t('rec.protect.overload')}</span>
              {overloadOn && <span className="text-orange">{overloadDb} dBFS</span>}
            </label>
            {overloadOn && (
              <input type="range" min={-20} max={0} step={0.5} value={overloadDb}
                onChange={e=>setOverloadDb(Number(e.target.value))} disabled={isRecording}
                className="flex-1 accent-orange" />
            )}
          </div>
          <div className="flex gap-4 flex-wrap">
            <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
              <input type="checkbox" checked={silenceStop} onChange={e=>setSilenceStop(e.target.checked)} disabled={isRecording}
                className="accent-teal w-3 h-3"/>
              <span className="text-muted">{t('rec.protect.silence')}</span>
              {silenceStop && <span className="text-teal">{silenceDur} s</span>}
            </label>
            {silenceStop && (
              <input type="range" min={0.5} max={30} step={0.5} value={silenceDur}
                onChange={e=>setSilenceDur(Number(e.target.value))} disabled={isRecording}
                className="flex-1 accent-teal" />
            )}
          </div>
        </div>
      </div>
      </div>
      <BugReportButton />
      </aside>

      {wizardCh != null && (
        <CalibrationWizard
          deviceId={selectedDev}
          deviceKeys={channelKeys(devKeys, wizardCh)}
          deviceLabel={devices.find(d=>d.deviceId===selectedDev)?.label ?? 'Default microphone'}
          sampleRate={sampleRate}
          channel={chanMode === 'multi' ? wizardCh : 0}
          channelCount={chanMode === 'multi' ? nChan : 1}
          stream={isArmed ? streamRef.current : null}
          onClose={()=>setWizardCh(null)}
          onSaved={(c)=>{
            const k = wizardCh
            if (k === 0) { setCal(c); calRef.current = c }
            else { const next = chanCalsRef.current.slice(); next[k] = c; setChanCals(next); chanCalsRef.current = next }
            setWizardCh(null)
            listDevices().catch(()=>{})       // the microphone's real name can be read now
            toast.success(tr('rec.toast.calibrated', { sens: c.sensitivityMvPa.toFixed(1) }))
          }}
        />
      )}

    </div>
  )
}

/** "How it works": one line (the steps) until it is opened; the choice is kept in this browser (issue #84). */
function HowFold({ children }: { children: React.ReactNode }) {
  const t = useT()
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('pysqa.recHelp') === '1' } catch { return false } })
  const toggle = () => setOpen(o => { try { localStorage.setItem('pysqa.recHelp', o ? '0' : '1') } catch { /* private mode */ } return !o })
  return (
    <div className="bg-surface border border-border rounded-xl text-xs text-muted leading-relaxed" data-testid="rec-help">
      <button type="button" onClick={toggle} aria-expanded={open}
        className="w-full flex items-center gap-3 px-4 min-h-[2.75rem] text-left hover:text-fg transition-colors">
        <span className="font-semibold text-fg shrink-0">{t('rec.help.title')}</span>
        <span className="truncate">{t('rec.help.steps')}</span>
        <span className="ml-auto shrink-0 text-teal">{open ? t('rec.help.hide') : t('rec.help.show')}</span>
      </button>
      {open && <div className="px-4 pb-3">{children}</div>}
    </div>
  )
}
