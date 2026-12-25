/**
 * The result of a metric in words (issue #113, epic #109): what the metric measures (from the Glossary), and what the value found means,
 * next to the result card. Pure: `dev-tests/test_metric_explain.js`.
 *
 * Two kinds of sentence:
 * - an **anchor**, exact, from the definition of the unit: loudness as the level of an equally loud 1 kHz tone (phon), a value as a fraction
 *   of the reference sound that defines 1 acum / asper / vacil / t.u., an A-weighted level against the 85 dB(A) limit of 8 h of exposure;
 * - a **band** (very low ... unusual): an indicative guide for reading the number, not a limit from a standard. The edges are in `BANDS`
 *   with the reason for each; TNR/PR use the prominence criterion of ECMA-74 the metric already returns, tonal audibility the sign of ΔL.
 */
import type { MetricKey } from '../types'

export type Lang = 'pt' | 'en'
export type Tone = 'low' | 'mid' | 'high' | 'unusual' | 'neutral'
export interface Explained {
  glossary: string          // id of the Glossary entry (what it is, how to read it)
  scale?: string            // scale of the example sounds (Documentation > Example sounds)
  band?: { tone: Tone; text: string }
  anchor?: string
}
type L = Record<Lang, string>

/** Glossary entry and example-sound scale of each metric. */
export const METRIC_GLOSSARY: Partial<Record<MetricKey, { glossary: string; scale?: string }>> = {
  loudness_zwk: { glossary: 'loudness', scale: 'loudness' },
  loudness_ecma: { glossary: 'loudness', scale: 'loudness' },
  sharpness_din: { glossary: 'agudeza', scale: 'sharpness' },
  sharpness_aures: { glossary: 'agudeza', scale: 'sharpness' },
  sharpness_bismarck: { glossary: 'agudeza', scale: 'sharpness' },
  sharpness_fastl: { glossary: 'agudeza', scale: 'sharpness' },
  roughness_dw: { glossary: 'flutuacao-rapida', scale: 'roughness' },
  roughness_ecma: { glossary: 'flutuacao-rapida', scale: 'roughness' },
  fluctuation_ecma: { glossary: 'flutuacao-lenta', scale: 'fluctuation' },
  tonality_aures: { glossary: 'tonalidade', scale: 'tonality' },
  tonality_ecma: { glossary: 'tonalidade', scale: 'tonality' },
  tnr_ecma: { glossary: 'tnr-pr' },
  pr_ecma: { glossary: 'tnr-pr' },
  tonal_audibility: { glossary: 'audibilidade-tonal' },
  ipm: { glossary: 'ipm' },
  sii_ansi: { glossary: 'sii' },
  level_laf: { glossary: 'laeq' },
  level_las: { glossary: 'laeq' },
  modulation_spectrum: { glossary: 'modulacao' },
}

/** Band edges: [upper edge, tone, PT, EN]; the last band has no upper edge. Indicative, see the reason of each group. */
type Band = [number, Tone, string, string]
/**
 * Loudness of ECMA-418-2 (sone_HMS) of a 1 kHz tone, free field, at 10, 15 ... 120 dB: by definition its level is the loudness level in phon.
 * It grows slower than the sone of ISO 532-1 (60 dB: 2.79, not 4), so Zwicker's formula does not apply (#293). Computed with
 * `loudness_ecma`; `dev-tests/test_postprocessing_truth.py` computes points of it again.
 */
export const ECMA_1KHZ_FROM_DB = 10
export const ECMA_1KHZ_SONE = [0.074, 0.138, 0.235, 0.366, 0.533, 0.740, 1.000, 1.326, 1.723, 2.203, 2.793, 3.536, 4.505, 5.765, 7.419, 9.588,
  12.442, 16.253, 21.459, 28.700, 38.854, 53.156, 73.468]
const BANDS: Record<string, { bands: Band[]; why: string }> = {
  // the phon scale: 1 sone = 40 phon, doubling every 10 phon; 4 sone = 60 phon (conversation), 16 = 80, 64 = 100 phon
  loudness: { why: 'phon', bands: [
    [1, 'low', 'muito baixa', 'very low'], [4, 'low', 'baixa', 'low'], [16, 'mid', 'moderada', 'moderate'],
    [64, 'high', 'alta', 'high'], [Infinity, 'unusual', 'muito alta, fora do comum', 'very high, unusual']] },
  // the same edges in phon (40, 60, 80, 100) on the ECMA-418-2 scale
  loudness_ecma: { why: 'phon', bands: [
    [1, 'low', 'muito baixa', 'very low'], [2.793, 'low', 'baixa', 'low'], [7.419, 'mid', 'moderada', 'moderate'],
    [21.459, 'high', 'alta', 'high'], [Infinity, 'unusual', 'muito alta, fora do comum', 'very high, unusual']] },
  // 1 acum = the critical-band noise at 1 kHz; most everyday sounds lie between 1 and 3 acum
  sharpness: { why: 'reference 1 acum', bands: [
    [1, 'low', 'baixa (som abafado)', 'low (dull sound)'], [2, 'mid', 'moderada', 'moderate'],
    [3, 'high', 'alta (som agudo)', 'high (sharp sound)'], [Infinity, 'unusual', 'muito alta, fora do comum', 'very high, unusual']] },
  // 1 asper = 1 kHz tone, 60 dB, 100 % AM at 70 Hz: the strongest roughness of a simple sound
  roughness: { why: 'reference 1 asper', bands: [
    [0.1, 'low', 'quase imperceptível', 'barely noticeable'], [0.3, 'low', 'baixa', 'low'], [0.7, 'mid', 'moderada', 'moderate'],
    [1.5, 'high', 'alta', 'high'], [Infinity, 'unusual', 'muito alta, fora do comum', 'very high, unusual']] },
  // 1 vacil = 1 kHz tone, 60 dB, 100 % AM at 4 Hz
  fluctuation: { why: 'reference 1 vacil', bands: [
    [0.1, 'low', 'quase imperceptível', 'barely noticeable'], [0.3, 'low', 'baixa', 'low'], [0.7, 'mid', 'moderada', 'moderate'],
    [1.5, 'high', 'alta', 'high'], [Infinity, 'unusual', 'muito alta, fora do comum', 'very high, unusual']] },
  // 1 t.u. = a pure tone (Aures: 1 kHz 60 dB; ECMA-418-2: 1 kHz 40 dB); broadband noise is near 0
  tonality: { why: 'reference 1 t.u.', bands: [
    [0.1, 'low', 'quase sem tom', 'almost no tone'], [0.3, 'mid', 'tom fraco', 'weak tone'],
    [0.7, 'high', 'tom claro', 'clear tone'], [Infinity, 'unusual', 'tom forte, perto de um tom puro', 'strong tone, close to a pure tone']] },
  // dB(A) of everyday places; 85 dB(A) is the limit of 8 h of occupational exposure (NR-15, ISO 1999 practice)
  level: { why: 'everyday levels', bands: [
    [35, 'low', 'muito silencioso (quarto à noite)', 'very quiet (bedroom at night)'], [55, 'low', 'silencioso (escritório calmo)', 'quiet (calm office)'],
    [70, 'mid', 'moderado (conversa, rua tranquila)', 'moderate (conversation, quiet street)'], [85, 'high', 'alto (trânsito intenso)', 'loud (heavy traffic)'],
    [Infinity, 'unusual', 'muito alto: acima do limite de 8 h de exposição (85 dB(A))', 'very loud: above the 8 h exposure limit (85 dB(A))']] },
  // modulation depth m: 0 = steady, 1 = the level goes to zero
  modulation: { why: 'depth 0..1', bands: [
    [0.1, 'low', 'quase sem modulação', 'almost no modulation'], [0.5, 'mid', 'modulação parcial', 'partial modulation'],
    [Infinity, 'high', 'modulação forte', 'strong modulation']] },
  // SII: values often quoted for communication (above 0.75 good, below 0.45 poor); not limits of ANSI S3.5
  sii: { why: 'communication', bands: [
    [0.45, 'low', 'inteligibilidade ruim', 'poor intelligibility'], [0.75, 'mid', 'inteligibilidade razoável', 'fair intelligibility'],
    [Infinity, 'high', 'inteligibilidade boa', 'good intelligibility']] },
}

const GROUP: Partial<Record<MetricKey, string>> = {
  loudness_zwk: 'loudness', loudness_ecma: 'loudness_ecma',
  sharpness_din: 'sharpness', sharpness_aures: 'sharpness', sharpness_bismarck: 'sharpness', sharpness_fastl: 'sharpness',
  roughness_dw: 'roughness', roughness_ecma: 'roughness', fluctuation_ecma: 'fluctuation',
  tonality_aures: 'tonality', tonality_ecma: 'tonality', level_laf: 'level', level_las: 'level',
  modulation_spectrum: 'modulation', sii_ansi: 'sii',
}

export function bandOf(group: string, v: number): Band | null {
  const g = BANDS[group]
  if (!g || !Number.isFinite(v)) return null
  return g.bands.find((b) => v < b[0]) ?? g.bands[g.bands.length - 1]
}

/** Loudness level (phon) of a loudness in sone: 40 + 10·log2(N) from 1 sone up; 40·(N + 0.0005)^0.35 below (Zwicker). */
export function phonOf(sone: number): number {
  return sone >= 1 ? 40 + 10 * Math.log2(sone) : 40 * Math.pow(sone + 0.0005, 0.35)
}

/** Loudness level (phon) of an ECMA-418-2 loudness: the level of the 1 kHz tone with that loudness (log-linear between the points of the table), null outside it. */
export function phonOfEcma(sone: number): number | null {
  const s = ECMA_1KHZ_SONE
  if (!(sone >= s[0] && sone <= s[s.length - 1])) return null
  const i = Math.min(s.length - 2, Math.max(0, s.findIndex((v) => v >= sone) - 1))
  return ECMA_1KHZ_FROM_DB + 5 * (i + Math.log(sone / s[i]) / Math.log(s[i + 1] / s[i]))
}

const fmt = (v: number, lang: Lang, digits = 2) =>
  Number(v.toPrecision(digits)).toLocaleString(lang === 'pt' ? 'pt-BR' : 'en-GB', { maximumFractionDigits: 3 })

const REF: Record<string, L> = {
  sharpness: { pt: 'o ruído de referência (1 acum, banda crítica em 1 kHz)', en: 'the reference noise (1 acum, critical band at 1 kHz)' },
  roughness: { pt: 'o tom de referência (1 asper: 1 kHz modulado 100 % a 70 Hz)', en: 'the reference tone (1 asper: 1 kHz, 100 % modulated at 70 Hz)' },
  fluctuation: { pt: 'o tom de referência (1 vacil: 1 kHz modulado 100 % a 4 Hz)', en: 'the reference tone (1 vacil: 1 kHz, 100 % modulated at 4 Hz)' },
  tonality: { pt: 'um tom puro de referência (1 t.u.)', en: 'a pure reference tone (1 t.u.)' },
}

function anchorText(group: string, v: number, lang: Lang): string | undefined {
  const pt = lang === 'pt'
  if (group === 'loudness' || group === 'loudness_ecma') {
    const level = group === 'loudness' ? phonOf(v) : phonOfEcma(v)
    if (level == null) return undefined
    const ph = Math.round(level)
    return pt ? `Soa tão forte quanto um tom de 1 kHz a cerca de ${ph} dB (${ph} phon).` : `As loud as a 1 kHz tone at about ${ph} dB (${ph} phon).`
  }
  if (REF[group] && v > 0) {
    const r = v / 1
    if (r >= 0.9 && r <= 1.1) return pt ? `Próximo de ${REF[group].pt}.` : `Close to ${REF[group].en}.`
    return r > 1
      ? (pt ? `Cerca de ${fmt(r, lang)} vezes ${REF[group].pt}.` : `About ${fmt(r, lang)} times ${REF[group].en}.`)
      : (pt ? `Cerca de ${Math.round(r * 100)} % de ${REF[group].pt}.` : `About ${Math.round(r * 100)} % of ${REF[group].en}.`)
  }
  if (group === 'level') {
    const d = v - 85
    return d >= 0
      ? (pt ? `${fmt(d, lang, 2)} dB acima de 85 dB(A), o limite de 8 h de exposição ocupacional.` : `${fmt(d, lang, 2)} dB above 85 dB(A), the 8 h occupational exposure limit.`)
      : (pt ? `${fmt(-d, lang, 2)} dB abaixo de 85 dB(A), o limite de 8 h de exposição ocupacional.` : `${fmt(-d, lang, 2)} dB below 85 dB(A), the 8 h occupational exposure limit.`)
  }
  return undefined
}

export interface ResultLike { global?: number | null; prominent?: boolean[] | null; error?: string; calibrated?: boolean }

/** What the result of `key` means, or null for a metric without an explanation. */
export function explainMetric(key: string, r: ResultLike | null | undefined, lang: Lang): Explained | null {
  const meta = METRIC_GLOSSARY[key as MetricKey]
  if (!meta) return null
  const out: Explained = { ...meta }
  if (!r || r.error) return out
  const pt = lang === 'pt'
  if (key === 'tnr_ecma' || key === 'pr_ecma') {
    const flags = r.prominent ?? []
    const n = flags.filter(Boolean).length
    out.band = n > 0
      ? { tone: 'high', text: pt ? `${n} ${n === 1 ? 'tom proeminente' : 'tons proeminentes'} pelo critério da ECMA-74` : `${n} prominent ${n === 1 ? 'tone' : 'tones'} by the ECMA-74 criterion` }
      : { tone: 'low', text: pt ? 'nenhum tom proeminente pelo critério da ECMA-74' : 'no prominent tone by the ECMA-74 criterion' }
    return out
  }
  if (key === 'tonal_audibility') {
    const v = r.global
    out.band = v == null
      ? { tone: 'low', text: pt ? 'nenhum tom encontrado' : 'no tone found' }
      : v > 0
        ? { tone: 'high', text: pt ? `tom audível: ${fmt(v, lang)} dB acima do limiar de mascaramento` : `audible tone: ${fmt(v, lang)} dB above the masking threshold` }
        : { tone: 'low', text: pt ? 'tom abaixo do limiar de mascaramento (não audível)' : 'tone below the masking threshold (not audible)' }
    return out
  }
  const v = r.global
  const group = GROUP[key as MetricKey]
  if (v == null || !group) return out
  if (r.calibrated === false) {
    // no band and no anchor without a calibration (#279): the value was computed with full scale = 1 Pa, so a phrase
    // like "quiet (calm office), 37 dB below 85 dB(A)" described the assumed scale, not the sound (a ~68 dB(A) file)
    out.band = { tone: 'neutral', text: pt ? 'sem calibração: calibre o arquivo para ler o valor em palavras' : 'not calibrated: calibrate the file to read the value in words' }
    return out
  }
  const b = bandOf(group, v)
  if (b) out.band = { tone: b[1], text: pt ? b[2] : b[3] }
  out.anchor = anchorText(group, v, lang)
  return out
}

export const BAND_GROUPS = Object.keys(BANDS)
