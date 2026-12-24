/**
 * Home page infographic of the validation (Documentation > Validation): how many cases pass, by area, the official
 * test files (ISO 532-1 Annex B, DIN 45692) drawn against their tolerance, the standards and why the numbers can be
 * trusted. The data is `pages/Docs/validation.json`, loaded only when the section scrolls into view.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, FileCheck2, GitBranch, Library, ScrollText, ShieldCheck } from 'lucide-react'
import { useT } from '../../i18n'
import { useThemeColor } from '../../hooks/useThemeColor'
import Reveal from './Reveal'
import { PHONE } from '../../utils/phone'
import { ACCENT_HEX } from './content'

interface Case {
  group: string; case: { pt: string; en: string }; expected: number | null; obtained: number | null
  mode: string; tolerance: number; pass: boolean; source_checked?: boolean
}
interface Validation { n_cases: number; n_pass: number; n_pending_source: number; n_known?: number; cases: Case[] }

const AREAS: { id: string; accent: keyof typeof ACCENT_HEX; groups: string[] }[] = [
  { id: 'psycho', accent: 'teal', groups: ['Loudness ISO 532-1', 'ISO 532-1 Annex B files', 'ECMA-418-2', 'Sharpness DIN 45692',
    'DIN 45692 test signals', 'Roughness', 'Roughness of AM tones', 'Fluctuation strength', 'Aures tonality', 'Tonal audibility', 'Binaural ECMA-418-2',
    'TNR and PR (ECMA-74)', 'Speech Intelligibility Index (ANSI S3.5)', 'Modulation spectrum'] },
  { id: 'levels', accent: 'orange', groups: ['A weighting', 'C weighting', '1/3-octave IEC 61260-1', 'Sound pressure levels',
    'Time-weighted levels', 'Spectrum'] },
  { id: 'vib', accent: 'amber', groups: ['Order analysis', 'Modal analysis (pLSCF)'] },
  { id: 'ref', accent: 'teal', groups: ['Reference sounds'] },
]

const STANDARDS = ['ISO 532-1', 'ECMA-418-2', 'DIN 45692', 'IEC 61672-1', 'IEC 61260-1', 'ECMA-74', 'ANSI S3.5', 'ISO/TS 20065']

function useValidation(load: boolean) {
  const [data, setData] = useState<Validation | null>(null)
  useEffect(() => {
    if (!load || data) return
    import('../Docs/validation.json').then((m) => setData(m.default as unknown as Validation))
  }, [load, data])
  return data
}

/** Ring with the share of cases that pass. */
function Ring({ pass, total }: { pass: number; total: number }) {
  const t = useT()
  const r = 64, c = 2 * Math.PI * r
  const [shown, setShown] = useState(0)
  useEffect(() => { const id = requestAnimationFrame(() => setShown(pass / Math.max(total, 1))); return () => cancelAnimationFrame(id) }, [pass, total])
  return (
    <div className="relative w-44 h-44 shrink-0">
      <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90" aria-hidden="true">
        <circle cx="80" cy="80" r={r} fill="none" stroke="rgb(var(--c-border))" strokeWidth="12" />
        <circle cx="80" cy="80" r={r} fill="none" stroke="rgb(var(--c-teal))" strokeWidth="12" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - shown)} style={{ transition: 'stroke-dashoffset 1.6s cubic-bezier(0.16,1,0.3,1)' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-4xl font-semibold text-fg tabular-nums">{pass}</span>
        <span className="text-xs text-muted">{t('home.v.of', { n: total })}</span>
      </div>
    </div>
  )
}

/** Phone width: the chart gets a narrower drawing so its labels keep a readable size. */
function useNarrow() {
  const q = PHONE
  const [n, setN] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches)
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return
    const m = matchMedia(q), on = () => setN(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return n
}

/** DIN 45692: expected sharpness with its tolerance band, the values PySQA computes as dots. */
function DinChart({ cases }: { cases: Case[] }) {
  const t = useT()
  const col = useThemeColor()
  const series = (prefix: string) => cases
    .filter((c) => c.group === 'DIN 45692 test signals' && c.case.en.startsWith(prefix))
    .map((c) => ({ f: Number(/(\d+) Hz/.exec(c.case.en)?.[1]), e: c.expected as number, o: c.obtained as number }))
    .sort((a, b) => a.f - b.f)
  const nb = series('Narrow'), bb = series('Broad')
  const narrow = useNarrow()
  const W = narrow ? 360 : 560, H = 260, L = 40, R = 12, T = 24, B = 34
  const x = (f: number) => L + (Math.log10(f / 200) / Math.log10(12000 / 200)) * (W - L - R)
  const y = (s: number) => T + (1 - s / 9) * (H - T - B)
  const tol = (s: number) => Math.max(0.05 * s, 0.05)
  const band = (s: typeof nb) => [...s.map((p) => `${x(p.f)},${y(p.e + tol(p.e))}`), ...[...s].reverse().map((p) => `${x(p.f)},${y(p.e - tol(p.e))}`)].join(' ')
  const line = (s: typeof nb) => s.map((p, i) => `${i ? 'L' : 'M'}${x(p.f)},${y(p.e)}`).join(' ')
  const nbC = col(ACCENT_HEX.orange), bbC = col(ACCENT_HEX.teal)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={t('home.v.din.aria')}>
      {[0, 3, 6, 9].map((s) => (
        <g key={s}>
          <line x1={L} x2={W - R} y1={y(s)} y2={y(s)} stroke="rgb(var(--c-border))" strokeDasharray="3 4" />
          <text x={L - 8} y={y(s) + 4} textAnchor="end" fontSize="11" fill="rgb(var(--c-muted))">{s}</text>
        </g>
      ))}
      {(narrow ? [250, 1000, 4000] : [250, 500, 1000, 2000, 4000, 8000]).map((f) => (
        <text key={f} x={x(f)} y={H - 14} textAnchor="middle" fontSize="11" fill="rgb(var(--c-muted))">{f >= 1000 ? `${f / 1000}k` : f}</text>
      ))}
      <text x={(L + W) / 2} y={H - 1} textAnchor="middle" fontSize="11" fill="rgb(var(--c-muted))">{t('home.v.din.x')}</text>
      <text x={L - 8} y={10} textAnchor="end" fontSize="11" fill="rgb(var(--c-muted))">acum</text>
      {[{ s: nb, c: nbC }, { s: bb, c: bbC }].map(({ s, c }, k) => (
        <g key={k}>
          <polygon points={band(s)} fill={c} opacity="0.16" />
          <path d={line(s)} fill="none" stroke={c} strokeWidth="1.5" opacity="0.7" className="home-draw" />
          {s.map((p, i) => (
            <circle key={p.f} cx={x(p.f)} cy={y(p.o)} r="3.6" fill={c} stroke="rgb(var(--c-surface))" strokeWidth="1.2"
              className="home-reveal is-in" style={{ transitionDelay: `${i * 40}ms` }}>
              <title>{`${p.f} Hz: ${t('home.v.din.exp')} ${p.e.toFixed(2)}, PySQA ${p.o.toFixed(3)} acum`}</title>
            </circle>
          ))}
        </g>
      ))}
    </svg>
  )
}

function Pillar({ icon: Icon, k }: { icon: typeof ShieldCheck; k: string }) {
  const t = useT()
  return (
    <div className="flex gap-3">
      <span className="shrink-0 grid place-items-center w-9 h-9 rounded-lg bg-teal/12 text-teal"><Icon size={18} aria-hidden="true" /></span>
      <div>
        <h3 className="text-sm font-semibold text-fg">{t(`home.v.p.${k}`)}</h3>
        <p className="text-[12px] text-fg-soft leading-relaxed">{t(`home.v.p.${k}.d`)}</p>
      </div>
    </div>
  )
}

export default function ValidationShowcase() {
  const t = useT()
  const col = useThemeColor()
  const ref = useRef<HTMLElement | null>(null)
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (!el || near) return
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setNear(true); io.disconnect() } }, { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [near])
  const data = useValidation(near)

  const areas = useMemo(() => AREAS.map((a) => {
    const cs = data?.cases.filter((c) => a.groups.includes(c.group)) ?? []
    return { ...a, n: cs.length, pass: cs.filter((c) => c.pass).length }
  }), [data])
  const maxArea = Math.max(1, ...areas.map((a) => a.n))
  const iso = data?.cases.filter((c) => c.group === 'ISO 532-1 Annex B files') ?? []
  const isoFiles = new Set(iso.map((c) => c.case.en.split(':')[0])).size

  return (
    <section ref={ref} aria-labelledby="home-valid">
      <Reveal className="mb-8 max-w-3xl">
        <span className="eyebrow text-teal">{t('home.v.kicker')}</span>
        <h2 id="home-valid" className="mt-1 text-2xl sm:text-3xl font-semibold text-fg">{t('home.v.title')}</h2>
        <p className="mt-2 text-sm text-muted">{t('home.v.lead')}</p>
      </Reveal>

      {/* score + areas */}
      <Reveal className="rounded-2xl border border-border bg-surface p-5 sm:p-8 grid gap-8 lg:grid-cols-[auto_1fr] items-center">
        <div className="flex flex-col sm:flex-row lg:flex-col items-center gap-4 text-center">
          {data ? <Ring pass={data.n_pass} total={data.n_cases} /> : <div className="w-44 h-44 rounded-full border-[12px] border-border" />}
          <div className="max-w-[15rem]">
            <p className="text-sm font-semibold text-fg">{data?.n_known ? t('home.v.ringKnown') : t('home.v.ring')}</p>
            <p className="text-[12px] text-muted leading-snug mt-1">{t('home.v.ring.d')}</p>
            {!!data?.n_known && (
              <Link to="/docs/validacao#limitacoes" className="mt-1 inline-block text-[12px] text-amber hover:underline">
                {t('home.v.known', { n: data.n_known })}
              </Link>
            )}
          </div>
        </div>
        <ul className="flex flex-col gap-4">
          {areas.map((a, i) => {
            const c = col(ACCENT_HEX[a.accent])
            return (
              <li key={a.id} className="list-none">
                <div className="flex items-baseline justify-between gap-3 mb-1.5">
                  <span className="text-sm font-medium text-fg">{t(`home.v.a.${a.id}`)}</span>
                  <span className="text-xs text-muted tabular-nums">{t('home.v.cases', { n: a.n })}</span>
                </div>
                <div className="h-2.5 rounded-full bg-fg/5 overflow-hidden">
                  <div className="h-full rounded-full home-grow-x" style={{ width: `${(a.n / maxArea) * 100}%`, background: c, animationDelay: `${i * 120}ms` }} />
                </div>
                <p className="mt-1 text-[12px] text-fg-soft">{t(`home.v.a.${a.id}.d`)}</p>
              </li>
            )
          })}
        </ul>
      </Reveal>

      {/* official files */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <Reveal className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="eyebrow">DIN 45692</span>
              <h3 className="text-base font-semibold text-fg">{t('home.v.din.title')}</h3>
            </div>
            <span className="text-xs font-semibold px-2 py-1 rounded-full bg-teal/15 text-teal whitespace-nowrap">41/41 ✓</span>
          </div>
          <p className="mt-1 text-[12px] text-fg-soft leading-relaxed">{t('home.v.din.d')}</p>
          <div className="mt-3">{data && <DinChart cases={data.cases} />}</div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-fg-soft">
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: col(ACCENT_HEX.orange) }} />{t('home.v.din.nb')}</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: col(ACCENT_HEX.teal) }} />{t('home.v.din.bb')}</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-4 h-2.5 rounded-sm bg-fg/15" />{t('home.v.din.band')}</span>
          </div>
        </Reveal>

        <Reveal className="rounded-2xl border border-border bg-surface p-5 sm:p-6 flex flex-col">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="eyebrow">ISO 532-1 · {t('home.v.iso.annex')}</span>
              <h3 className="text-base font-semibold text-fg">{t('home.v.iso.title')}</h3>
            </div>
            <span className="text-xs font-semibold px-2 py-1 rounded-full bg-teal/15 text-teal whitespace-nowrap">{iso.filter((c) => c.pass).length}/{iso.length} ✓</span>
          </div>
          <p className="mt-1 text-[12px] text-fg-soft leading-relaxed">{t('home.v.iso.d', { n: isoFiles || 20 })}</p>
          <dl className="mt-4 grid grid-cols-2 gap-3">
            {(['curve', 'nmax', 'n5', 'files'] as const).map((k) => (
              <div key={k} className="rounded-xl bg-fg/5 p-3">
                <dt className="text-[11px] text-muted leading-snug">{t(`home.v.iso.${k}`)}</dt>
                <dd className="text-xl font-semibold text-fg tabular-nums mt-0.5">{t(`home.v.iso.${k}.v`, { n: isoFiles || 20 })}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {['airplane', 'car', 'hairdryer', 'hammer', 'door', 'coins', 'typewriter', 'woodpecker'].map((s) => (
              <span key={s} className="text-[11px] px-2 py-0.5 rounded-full border border-border text-fg-soft">{t(`home.v.iso.s.${s}`)}</span>
            ))}
          </div>
        </Reveal>
      </div>

      {/* standards + pillars */}
      <Reveal className="mt-6 rounded-2xl border border-teal/30 bg-gradient-to-br from-teal/10 via-surface to-orange/5 p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted mr-1">{t('home.v.std')}</span>
          {STANDARDS.map((s) => (
            <span key={s} className="text-xs font-mono px-2.5 py-1 rounded-md border border-border bg-surface text-fg">{s}</span>
          ))}
        </div>
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <Pillar icon={FileCheck2} k="official" />
          <Pillar icon={GitBranch} k="ci" />
          <Pillar icon={ScrollText} k="trace" />
          <Pillar icon={Library} k="open" />
        </div>
        <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-5 border-t border-border/70">
          <p className="text-[12px] text-muted flex items-start gap-1.5 max-w-2xl">
            <ShieldCheck size={14} className="shrink-0 mt-0.5 text-amber" aria-hidden="true" />
            {t('home.v.honest', { n: data?.n_pending_source ?? 53 })}
          </p>
          <Link to="/docs/validacao" className="btn btn-primary h-10 px-4 text-sm shrink-0">
            {t('home.v.cta', { n: data?.n_cases ?? 232 })}<ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </Reveal>
    </section>
  )
}
