import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { AlertTriangle, Check, ChevronDown, ChevronUp, Download, ExternalLink, Headphones, SlidersHorizontal, Trash2, Upload, Wand2, X } from 'lucide-react'
import clsx from 'clsx'
import FileDropzone from '../../components/FileDropzone'
import ImportCallout from '../../components/ImportCallout'
import InfoTip from '../../components/ui/InfoTip'
import { useStore } from '../../store/useStore'
import { StepId, useAuralStore } from '../../store/useAuralStore'
import { toast } from '../../store/useToast'
import { useLang, useLocale, useT } from '../../i18n'
import { getStreamUrl, uploadFiles, isAbort } from '../../api/audioApi'
import {
  Catalog, deleteAsset, fetchCatalog, fetchHrtfResponse, fetchPreview, HrtfResponse, listAssets, renderToSession,
  NO_HEADPHONE, NO_LEVEL, SPHERE_ID, uploadHrtf,
} from '../../api/auralizationApi'
import HrtfMap from './HrtfMap'
import ResponsePlot from './ResponsePlot'
import AbPlayer from './AbPlayer'
import EnvironmentSection from './EnvironmentSection'
import HeadphoneSection from './HeadphoneSection'
import LevelSection from './LevelSection'
import NoiseSection from './NoiseSection'
import ScenesBar from './ScenesBar'
import ChainMenu from './ChainMenu'
import { applyChain, currentChain, storeChain, storedChain } from './chainIO'
import { isDefault, parseChainFile } from '../../utils/auralChain'
import { AUDIO_EXT_RE } from '../../utils/audioFormats'
import { filesDetail, useBusyWhile } from '../../store/useBusy'
import { messageOf } from '../../api/errors'
import NumField from '../../components/ui/NumField'
import { applySyntheticRoom, envInUse } from './synthRoom'

const STEPS: StepId[] = ['environment', 'hrtf', 'noise', 'headphone', 'level']

// the chain kept in this browser is put back once per visit of the site, after the server's files are known (#31)
let restoreTried = false

/** "Sennheiser HD600" from a library id such as lib:sbaf:cEAR32:Sennheiser-HD600 */
const libName = (id: string) => id.split(':').slice(3).join(':').replace(/-/g, ' ')

type Phase = 'on' | 'ok' | 'off'

/** Where the user is: audio, scenario, listen and create. */
function Stepper({ phases, sourceName }: { phases: [Phase, Phase, Phase]; sourceName?: string }) {
  const t = useT()
  const labels = [sourceName ? `${t('aur.guide.step1')}: ${sourceName}` : t('aur.guide.step1'), t('aur.guide.step2'), t('aur.guide.step3')]
  return (
    <ol className="flex items-center gap-2 flex-wrap text-xs" aria-label={t('aur.chain.title')}>
      {labels.map((label, i) => (
        <li key={i} className="flex items-center gap-2 min-w-0" aria-current={phases[i] === 'on' ? 'step' : undefined}>
          {i > 0 && <span className="w-4 h-px bg-border shrink-0" aria-hidden="true" />}
          <span className={clsx('flex items-center gap-2 rounded-full border px-3 py-1.5 min-w-0',
            phases[i] === 'on' ? 'border-teal bg-teal/10 text-teal' : phases[i] === 'ok' ? 'border-border text-teal' : 'border-border text-muted')}>
            <span className={clsx('w-[18px] h-[18px] rounded-full flex items-center justify-center text-[11px] font-medium shrink-0',
              phases[i] === 'on' ? 'bg-teal text-dark' : phases[i] === 'ok' ? 'bg-teal/25 text-teal' : 'bg-panel')}>
              {phases[i] === 'ok' ? <Check size={11} aria-hidden="true" /> : i + 1}
            </span>
            <span className="truncate">{label}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

/** One tab of the fine adjustments. */
function TabBtn({ step, label, configured, selected, onSelect }: { step: StepId; label: string; configured: boolean; selected: boolean; onSelect: () => void }) {
  const t = useT()
  return (
    <button
      role="tab" id={`aur-tab-${step}`} aria-selected={selected} aria-controls="aur-panel" tabIndex={selected ? 0 : -1} onClick={onSelect}
      className={clsx('flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal',
        selected ? 'bg-teal text-dark font-semibold' : 'bg-panel text-muted hover:text-fg')}
    >
      {label}
      {configured && <><Check size={12} className={selected ? 'text-dark' : 'text-teal'} aria-hidden="true" /><span className="sr-only">{t('aur.step.on')}</span></>}
    </button>
  )
}

export default function AuralizationPage() {
  const t = useT()
  const lang = useLang((s) => s.lang)
  const locale = useLocale()
  const fmt = (n: number, d = 1) => n.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d })
  const navigate = useNavigate()
  const ear = (v: number | null) => (v == null ? '—' : fmt(v))
  const { sessionId, files, addFiles, selectFile, calibrations, setCalibration } = useStore()
  const { step, setStep, sourceId, scene, hrtf, env, noise, headphone, level, synth, synthAssetId, synthUsed, assets, lastRender, setSource, setHrtf, setEnv, setHeadphone, setAssets, setLastRender } = useAuralStore()
  // keeping the level of a recording needs the calibration of the microphone; without it there is nothing to keep
  const calibrated = sourceId != null && calibrations[sourceId] != null
  const lvEff = useMemo(() => (level.mode === 'source' && !calibrated ? NO_LEVEL : level), [level, calibrated])
  const hpEff = useMemo(() => (headphone.mode !== 'off' && !headphone.asset ? NO_HEADPHONE : headphone), [headphone])
  // a room type without a file chosen yet means no room
  const envEff = useMemo(() => envInUse(env, synthAssetId, synthUsed, assets), [env, synthAssetId, synthUsed, assets])

  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [sofaBusy, setSofaBusy] = useState(false)
  const [response, setResponse] = useState<HrtfResponse | null>(null)
  const [preview, setPreview] = useState<{ url: string; peakDbfs: number; gainDb: number | null; silent: boolean } | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [rendering, setRendering] = useState(false)
  const [upDetail, setUpDetail] = useState('')
  useBusyWhile(uploading, t('busy.upload'), { detail: upDetail })
  useBusyWhile(sofaBusy, t('busy.sofa'))
  useBusyWhile(rendering, t('busy.render'))
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const sofaInput = useRef<HTMLInputElement>(null)
  const [adv, setAdv] = useState(false)

  const source = files.find((f) => f.audio_id === sourceId) ?? null
  const fs = source?.sample_rate ?? 48000

  // The first file of the session is the source until the user picks another
  useEffect(() => {
    if (!source && files.length) setSource(files[0].audio_id)
  }, [files, source, setSource])

  // What the server still holds (it forgets on a restart): drop a set that is gone
  useEffect(() => {
    void listAssets(sessionId).then((list) => {
      const room = synthUsed && env.asset === synthAssetId ? { params: synthUsed, name: assets.find((a) => a.asset_id === synthAssetId)?.name ?? t('aur.chain.synthName') } : null
      setAssets(list)
      if (hrtf.asset !== SPHERE_ID && !list.some((a) => a.asset_id === hrtf.asset)) setHrtf({ asset: SPHERE_ID })
      if (env.asset && !list.some((a) => a.asset_id === env.asset)) {
        setEnv({ type: 'none', asset: null })
        if (room) void applySyntheticRoom(sessionId, fs, room.name, room.params).catch(() => undefined)   // made again from its numbers
      }
      if (headphone.asset && !headphone.asset.startsWith('lib:') && !list.some((a) => a.asset_id === headphone.asset)) setHeadphone({ mode: 'off', asset: null })
      if (restoreTried) return
      restoreTried = true
      const raw = storedChain()
      const kept = raw ? parseChainFile(raw) : null
      if (!kept?.ok || !isDefault(currentChain())) return
      void fetchCatalog().catch(() => null).then((cat) => {
        const name = cat?.scenes?.find((sc) => sc.id === kept.chain.scene)?.name[lang] ?? t('aur.chain.synthName')
        return applyChain(kept.chain, sessionId, fs, name)
      }).then((missing) => toast.info(missing.length ? t('aur.chain.missing', { list: missing.join(', ') }) : t('aur.chain.restored')))
        .catch(() => undefined)
    })
    void fetchCatalog().then(setCatalog).catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  // every change of the chain is kept in this browser (once the kept one was put back)
  useEffect(() => {
    if (restoreTried) storeChain(currentChain())
  }, [hrtf, env, noise, headphone, level, synth, synthAssetId, scene, assets])

  // Response of the ears: cheap, so it follows every change
  useEffect(() => {
    const ctrl = new AbortController()
    const id = window.setTimeout(() => {
      fetchHrtfResponse(sessionId, hrtf, fs, ctrl.signal).then(setResponse).catch((e) => {
        if (!isAbort(e)) setResponse(null)
      })
    }, 200)
    return () => { window.clearTimeout(id); ctrl.abort() }
  }, [sessionId, hrtf, fs])

  // Preview of the first seconds, rebuilt shortly after each change
  useEffect(() => {
    if (!sourceId) { setPreview(null); return }
    const ctrl = new AbortController()
    let made: string | null = null
    setPreviewBusy(true)
    setPreviewError('')
    const id = window.setTimeout(() => {
      fetchPreview(sessionId, sourceId, hrtf, envEff, noise, hpEff, lvEff, 0, ctrl.signal)
        .then((p) => { made = p.url; setPreview((old) => { if (old) URL.revokeObjectURL(old.url); return p }) })
        .catch((e) => { if (!isAbort(e)) setPreviewError(messageOf(e)) })
        .finally(() => { if (!ctrl.signal.aborted) setPreviewBusy(false) })
    }, 600)
    return () => { window.clearTimeout(id); ctrl.abort(); if (made && !ctrl.signal.aborted) URL.revokeObjectURL(made) }
  }, [sessionId, sourceId, hrtf, envEff, noise, hpEff, lvEff])
  useEffect(() => () => { setPreview((old) => { if (old) URL.revokeObjectURL(old.url); return null }) }, [])

  const handleFiles = async (list: File[]) => {
    setUpDetail(filesDetail(list, lang === 'pt' ? 'pt-BR' : 'en-US', (n) => t('busy.more', { n })))
    setUploading(true); setUploadError('')
    try {
      const uploaded = await uploadFiles(sessionId, list)
      addFiles(uploaded)
      if (uploaded[0]) setSource(uploaded[0].audio_id)
    } catch (e: any) { setUploadError(messageOf(e)) } finally { setUploading(false) }
  }

  const handleSofa = async (file: File | undefined) => {
    if (!file) return
    setSofaBusy(true)
    try {
      const asset = await uploadHrtf(sessionId, file)
      setAssets([...assets, asset])
      setHrtf({ asset: asset.asset_id })
      toast.success(t('aur.hrtf.uploaded', { name: asset.name }))
    } catch (e: any) { toast.error(messageOf(e)) } finally {
      setSofaBusy(false)
      if (sofaInput.current) sofaInput.current.value = ''
    }
  }

  const removeAsset = async () => {
    if (hrtf.asset === SPHERE_ID) return
    await deleteAsset(sessionId, hrtf.asset)
    setAssets(assets.filter((a) => a.asset_id !== hrtf.asset))
    setHrtf({ asset: SPHERE_ID })
  }

  const render = async () => {
    if (!sourceId) return
    setRendering(true)
    try {
      const r = await renderToSession(sessionId, sourceId, hrtf, envEff, noise, hpEff, lvEff)
      addFiles([r])
      if (r.calibration) setCalibration(r.audio_id, r.calibration.sensitivity_mv_pa, r.calibration.fs_voltage)   // the level at the ear (#31)
      setLastRender(r)
      toast.success(t('aur.render.done', { name: r.name }))
    } catch (e: any) { toast.error(messageOf(e)) } finally { setRendering(false) }
  }

  // arrows, Home and End move between the cards of the chain
  const onTabKeys = (e: React.KeyboardEvent) => {
    const i = STEPS.indexOf(step)
    const next = e.key === 'ArrowRight' ? STEPS[(i + 1) % STEPS.length] : e.key === 'ArrowLeft' ? STEPS[(i + STEPS.length - 1) % STEPS.length]
      : e.key === 'Home' ? STEPS[0] : e.key === 'End' ? STEPS[STEPS.length - 1] : null
    if (!next) return
    e.preventDefault()
    setStep(next)
    window.setTimeout(() => document.getElementById(`aur-tab-${next}`)?.focus(), 0)
  }

  const asset = assets.find((a) => a.asset_id === hrtf.asset)
  const setName = hrtf.asset === SPHERE_ID ? t('aur.hrtf.sphere') : asset?.name ?? '—'
  const modelDesc = useMemo(() => catalog?.builtin.find((b) => b.id === SPHERE_ID)?.description[lang] ?? '', [catalog, lang])
  const clipped = (preview?.peakDbfs ?? -200) > 0
  const sceneName = catalog?.scenes?.find((sc) => sc.id === scene)?.name[lang]
  // what is set, shown while the fine adjustments are folded
  const chips = [
    sceneName ?? (envEff.type === 'none' ? t('aur.env.type.none') : assets.find((a) => a.asset_id === envEff.asset)?.name ?? '—'),
    envEff.type === 'brir' ? t('aur.chain.ignored') : !hrtf.enabled ? t('aur.hrtf.offChip') : `${setName} · ${t('aur.chain.pos', { az: hrtf.azimuth, el: hrtf.elevation })}`,
    noise.type === 'none' ? t('aur.noise.type.none') : `${t(`aur.noise.type.${noise.type}`)} · ${noise.snr_db} dB`,
    hpEff.mode === 'off' ? t('aur.hp.mode.off') : hpEff.asset?.startsWith('lib:') ? libName(hpEff.asset) : assets.find((a) => a.asset_id === hpEff.asset)?.name ?? '—',
    lvEff.mode === 'off' ? t('aur.lv.mode.off') : lvEff.mode === 'spl' ? `${lvEff.target_db_spl} dB SPL` : t('aur.lv.mode.source'),
  ]

  return (
    // a phone scrolls the whole page (files, steps, settings) with the player kept at the bottom; from sm up each column scrolls on its own
    <div className="flex flex-1 flex-col overflow-y-auto sm:overflow-hidden sm:flex-row">
      <h1 className="sr-only">{t('aur.page.title')}</h1>
      {files.length > 0 && (
      <aside className="flex flex-col gap-5 p-4 border-b sm:border-b-0 sm:border-r border-border overflow-y-auto shrink-0 sm:w-64 lg:w-80">
        {files.length > 0 && (
          <>
        <FileDropzone onFiles={handleFiles} disabled={uploading} highlight={false} />
        {uploading && <p className="text-[11px] text-teal text-center animate-pulse">{t('pp.page.uploading')}</p>}
        {uploadError && <p className="text-[11px] text-red-400 text-center">{uploadError}</p>}
          </>
        )}
        {files.length > 0 && (
          <div className="space-y-1">
            <p className="eyebrow flex items-center gap-1.5">{t('aur.source.pick')}<InfoTip label={t('aur.page.title')} testId="aur-intro">{t('aur.page.intro')}</InfoTip></p>
            <ul className="flex flex-col gap-1" role="radiogroup" aria-label={t('aur.source.pick')}>
              {files.map((f) => (
                <li key={f.audio_id}>
                  <button
                    role="radio" aria-checked={f.audio_id === sourceId} onClick={() => setSource(f.audio_id)}
                    className={clsx('w-full text-left rounded px-3 py-2 border text-xs transition-colors',
                      f.audio_id === sourceId ? 'bg-teal/15 border-teal/40' : 'bg-panel border-border hover:border-teal/30')}
                  >
                    <span className="block font-semibold line-clamp-3 [overflow-wrap:anywhere]" title={f.name}>{f.name.replace(AUDIO_EXT_RE, '')}</span>
                    <span className="text-[11px] text-muted">
                      {fmt(f.duration_s)} s · {f.sample_rate / 1000} kHz · {f.channels === 1 ? 'Mono' : t('pp.list.stereo')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {(source?.channels ?? 1) > 1 && <p className="text-[11px] text-amber">{t('aur.source.downmix')}</p>}
          </div>
        )}
      </aside>
      )}

      <main className="flex-1 flex flex-col sm:overflow-hidden">
        <div className="flex-1 sm:overflow-y-auto">
        <div className="mx-auto max-w-5xl p-6 space-y-5">
          {source && <Stepper phases={['ok', 'on', lastRender ? 'ok' : 'off']} sourceName={source.name.replace(AUDIO_EXT_RE, '')} />}

          {!source && (
            <div className="pt-6 sm:pt-16">
              <ImportCallout onFiles={handleFiles} disabled={uploading} title={t('aur.empty.title')}
                steps={[t('aur.empty.s1'), t('aur.empty.s2'), t('aur.empty.s3')]}
                footer={<>
                  {uploading && <p className="text-xs text-teal animate-pulse">{t('pp.page.uploading')}</p>}
                  {uploadError && <p className="text-xs text-red-400">{uploadError}</p>}
                </>} />
            </div>
          )}

          {source && (
            <>
              <ScenesBar onOpenAdvanced={() => setAdv(true)} />

              {/* ── Fine adjustments (optional) ───────────────────────── */}
              <section className="space-y-4" aria-labelledby="aur-fine">
                {/* #106: the settings are a real button that says what is inside, not a small link at the far right */}
                <div className="rounded-xl border border-border bg-surface px-4 py-3 space-y-2">
                  <div className="flex items-center gap-3 flex-wrap">
                    <div className="min-w-0 flex-1">
                      <h2 id="aur-fine" className="text-sm font-semibold">{t('aur.guide.fine')}</h2>
                      <p className="text-xs text-muted">{t('aur.guide.fineHint')}</p>
                    </div>
                    <ChainMenu fs={fs} synthName={sceneName ?? t('aur.chain.synthName')} />
                    <button
                      onClick={() => setAdv(!adv)} aria-expanded={adv} aria-controls="aur-fine-body" data-testid="aur-adjust"
                      className={clsx('btn btn-sm shrink-0', adv ? 'btn-secondary' : 'border border-teal/60 bg-teal/10 text-teal hover:bg-teal/20')}
                    >
                      <SlidersHorizontal size={14} aria-hidden="true" />
                      {adv ? t('aur.guide.collapse') : t('aur.guide.adjust')}
                      {adv ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                    </button>
                  </div>
                  {!adv && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {chips.map((c, i) => <span key={i} className="rounded bg-panel px-2 py-0.5 text-xs text-muted">{c}</span>)}
                    </div>
                  )}
                </div>

                {adv && (
                  <div id="aur-fine-body" className="space-y-4">
                    <div role="tablist" aria-label={t('aur.guide.fine')} onKeyDown={onTabKeys} className="flex gap-1 flex-wrap">
                      <TabBtn step="environment" label={t('aur.chain.environment')} configured={envEff.type !== 'none'} selected={step === 'environment'} onSelect={() => setStep('environment')} />
                      <TabBtn step="hrtf" label={t('aur.guide.tabHrtf')} configured={hrtf.enabled && envEff.type !== 'brir'} selected={step === 'hrtf'} onSelect={() => setStep('hrtf')} />
                      <TabBtn step="noise" label={t('aur.chain.noise')} configured={noise.type !== 'none'} selected={step === 'noise'} onSelect={() => setStep('noise')} />
                      <TabBtn step="headphone" label={t('aur.chain.headphone')} configured={hpEff.mode !== 'off'} selected={step === 'headphone'} onSelect={() => setStep('headphone')} />
                      <TabBtn step="level" label={t('aur.chain.level')} configured={lvEff.mode !== 'off'} selected={step === 'level'} onSelect={() => setStep('level')} />
                    </div>

                    <div role="tabpanel" id="aur-panel" aria-labelledby={`aur-tab-${step}`} className="space-y-4">
                      {step === 'environment' && <EnvironmentSection />}

        {step === 'hrtf' && (
        <section className={clsx('rounded-xl border border-border bg-surface p-4 space-y-4', envEff.type === 'brir' && 'opacity-50')} aria-labelledby="aur-hrtf">
          <h2 id="aur-hrtf" className="text-sm font-semibold">{t('aur.hrtf.title')}</h2>
          <label className="flex items-center gap-2 text-xs cursor-pointer w-fit">
            <input type="checkbox" className="accent-teal" checked={hrtf.enabled && envEff.type !== 'brir'} disabled={envEff.type === 'brir'} data-testid="aur-hrtf-on"
              onChange={(e) => setHrtf({ enabled: e.target.checked })} />
            {t('aur.hrtf.on')}
          </label>
          {envEff.type !== 'brir' && !hrtf.enabled && <p className="text-xs text-muted" data-testid="aur-hrtf-off">{t('aur.hrtf.offNote')}</p>}
          {hrtf.enabled && (<>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-muted" htmlFor="aur-set">{t('aur.hrtf.set')}</label>
            <select
              id="aur-set" value={hrtf.asset} onChange={(e) => setHrtf({ asset: e.target.value })}
              className="bg-dark border border-field rounded px-2 py-1 text-xs focus:border-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"
            >
              <option value={SPHERE_ID}>{t('aur.hrtf.sphere')}</option>
              {assets.filter((a) => a.kind === 'hrtf').map((a) => <option key={a.asset_id} value={a.asset_id}>{a.name}</option>)}
            </select>
            <input ref={sofaInput} type="file" accept=".sofa" className="hidden" onChange={(e) => void handleSofa(e.target.files?.[0])} />
            <button
              onClick={() => sofaInput.current?.click()} disabled={sofaBusy}
              className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded border border-field hover:border-teal hover:text-teal disabled:opacity-40"
            >
              <Upload size={13} aria-hidden="true" /> {sofaBusy ? t('aur.hrtf.reading') : t('aur.hrtf.upload')}
            </button>
            {hrtf.asset !== SPHERE_ID && (
              <button title={t('aur.hrtf.remove')} onClick={() => void removeAsset()} aria-label={t('aur.hrtf.remove')} className="text-muted hover:text-red-400 p-1">
                <Trash2 size={14} />
              </button>
            )}
          </div>
          <p className="text-[11px] text-muted">
            {hrtf.asset === SPHERE_ID
              ? modelDesc
              : asset ? t('aur.hrtf.info', { dirs: asset.n_directions, taps: asset.n_taps, khz: (asset.sample_rate / 1000).toFixed(1) }) : ''}
          </p>

          <div className="grid gap-4 md:grid-cols-[220px_1fr] items-start">
            <div className="flex flex-col items-center gap-3">
              <HrtfMap azimuth={hrtf.azimuth} onChange={(az) => setHrtf({ azimuth: az })} />
              <p className="text-[11px] text-muted text-center">{t('aur.map.hint')}</p>
            </div>
            <div className="space-y-3">
              <Slider id="az" label={t('aur.param.az')} unit="°" min={-180} max={180} step={1} value={hrtf.azimuth} onChange={(v) => setHrtf({ azimuth: v })} />
              <Slider id="el" label={t('aur.param.el')} unit="°" min={-90} max={90} step={1} value={hrtf.elevation} onChange={(v) => setHrtf({ elevation: v })} />
              <Slider id="dist" label={t('aur.param.dist')} unit=" m" min={0.2} max={10} step={0.1} value={hrtf.distance_m} onChange={(v) => setHrtf({ distance_m: v })} />
              {envEff.type === 'rir' && hrtf.distance_m !== 1 ? (
                <p className="text-[11px] text-amber" role="status" data-testid="aur-dist-warn">
                  {t('aur.param.distRoom', { db: fmt(-20 * Math.log10(hrtf.distance_m)) })}{' '}
                  <button type="button" onClick={() => setHrtf({ distance_m: 1 })} className="underline hover:text-fg">{t('aur.param.distReset')}</button>
                </p>
              ) : (
                <p className="text-[11px] text-muted">
                  {envEff.type === 'rir' ? t('aur.param.distRoomOk') : t('aur.param.distNote', { db: fmt(response?.distance_gain_db ?? 0) })}
                </p>
              )}
              <ResponsePlot data={response} />
              {response && (
                <p className="text-[11px] text-muted">
                  {t('aur.resp.itd', { itd: fmt(response.itd_ms, 2) })} · {t('aur.resp.dir', { az: Math.round(response.azimuth), el: Math.round(response.elevation) })}
                </p>
              )}
            </div>
          </div>
          </>)}
        </section>
        )}

                      {step === 'noise' && <NoiseSection />}

                      {step === 'headphone' && <HeadphoneSection />}

                      {step === 'level' && <LevelSection gainDb={lvEff.mode === 'off' ? null : preview?.gainDb ?? null} calibrated={calibrated} />}
                    </div>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
        </div>

        {/* ── Listen and create the file (always on screen) ───────────── */}
        {source && (
          <section className="shrink-0 border-t border-border bg-surface sticky bottom-0 z-10 sm:static" aria-labelledby="aur-play">
            <h2 id="aur-play" className="sr-only">{t('aur.play.title')}</h2>
            <div className="mx-auto max-w-5xl px-3 sm:px-6 py-2 sm:py-3 space-y-2 max-h-[45vh] overflow-y-auto">
              <div className="flex items-center gap-2 sm:gap-4 flex-wrap">
                <div className="flex-1 min-w-[240px] sm:min-w-[300px]">
                  <AbPlayer
                    originalUrl={sourceId ? getStreamUrl(sessionId, sourceId) : null}
                    processedUrl={preview?.url ?? null}
                    busy={previewBusy}
                  />
                </div>
                <button
                  onClick={() => void render()} disabled={!sourceId || rendering} title={t('aur.render.help')}
                  className="btn btn-primary"
                >
                  <Wand2 size={15} aria-hidden="true" /> {rendering ? t('aur.render.working') : t('aur.render.button')}
                </button>
              </div>
              <p className="hidden sm:flex text-xs text-muted items-center gap-1.5">
                <Headphones size={12} aria-hidden="true" /> {t('aur.ab.note')}
              </p>
              {previewError && <p className="text-xs text-red-400">{previewError}</p>}
              {!previewError && preview?.silent && <p className="text-xs text-amber-300" role="status" data-testid="aur-preview-silent">{t('aur.ab.silent')}</p>}
              {lastRender && files.some((f) => f.audio_id === lastRender.audio_id) && (
                <div className="rounded-lg border border-teal/40 bg-teal/5 pl-3 pr-9 py-2 relative flex flex-wrap items-center gap-x-4 gap-y-2 text-xs" data-testid="aur-result" role="status">
                  <div className="min-w-0 flex-1 basis-64 space-y-0.5 [overflow-wrap:anywhere]">
                    <p><span className="text-muted">{t('aur.result.title')}:</span> <span className="font-semibold">{lastRender.name}</span> · {fmt(lastRender.duration_s)} s · {t('aur.render.peak', { db: fmt(lastRender.peak_dbfs) })}</p>
                    {lastRender.calibration ? (
                      <p className="text-teal flex items-center gap-1.5">
                        {t('aur.result.cal', { mv: fmt(lastRender.calibration.sensitivity_mv_pa, 1), spl: fmt(lastRender.calibration.fs_db_spl, 0) })}
                        <InfoTip label={t('aur.result.title')} testId="aur-result-tip">{t('aur.result.earTip', { spl: fmt(lastRender.calibration.fs_db_spl, 0) })}</InfoTip>
                      </p>
                    ) : <p className="text-muted">{t('aur.result.uncal')}</p>}
                    {lastRender.ear_levels && (
                      <p className="flex items-center gap-1.5" data-testid="aur-ears">
                        {t('aur.result.ears', { l: ear(lastRender.ear_levels.left), r: ear(lastRender.ear_levels.right), m: ear(lastRender.level_db_spl), u: lastRender.ear_levels.weighting === 'A' ? 'dB(A)' : 'dB' })}
                        <InfoTip label={t('aur.result.earsLabel')}>{t('aur.result.earsTip')}</InfoTip>
                      </p>
                    )}
                    {lastRender.notes.map((n) => <p key={n} className="text-amber">{n}</p>)}
                  </div>
                  <button type="button" onClick={() => { selectFile(lastRender.audio_id); navigate('/post-processing') }} className="btn btn-primary btn-sm" data-testid="aur-open-pp">
                    <ExternalLink size={13} aria-hidden="true" /> {t('aur.render.open')}
                  </button>
                  <a href={getStreamUrl(sessionId, lastRender.audio_id)} download={lastRender.name} className="btn btn-secondary btn-sm">
                    <Download size={13} aria-hidden="true" /> {t('aur.render.download')}
                  </a>
                  <button type="button" onClick={() => setLastRender(null)} className="absolute top-1.5 right-1.5 p-1 rounded text-muted hover:text-fg" title={t('aur.result.close')} aria-label={t('aur.result.close')}>
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              )}
              {clipped && (
                <p className="text-xs text-amber flex items-center gap-1.5">
                  <AlertTriangle size={13} aria-hidden="true" /> {t('aur.ab.clip', { db: fmt(preview!.peakDbfs) })}
                </p>
              )}

            </div>
          </section>
        )}
      </main>
    </div>
  )
}

function Slider({ id, label, unit, min, max, step, value, onChange }: {
  id: string; label: string; unit: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void
}) {
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={`aur-${id}`} className="text-xs text-muted w-24 shrink-0">{label}</label>
      <input
        id={`aur-${id}`} type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))} className="flex-1"
      />
      <NumField
        min={min} max={max} step={step} value={Number(value.toFixed(1))} aria-label={label} onChange={onChange}
        className="w-16 bg-dark border border-field rounded px-1.5 py-0.5 text-xs text-right focus:border-teal"
      />
      <span className="text-xs text-muted w-6">{unit.trim()}</span>
    </div>
  )
}
