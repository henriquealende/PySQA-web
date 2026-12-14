import { useRef, useState } from 'react'
import { Save, FolderOpen } from 'lucide-react'
import { useStore } from '../store/useStore'
import { downloadBlob } from '../api/exportApi'
import { buildConfig, parseConfig, ConfigError } from '../utils/analysisConfig'
import { toast } from '../store/useToast'
import { applyConfig } from '../api/applyConfig'
import ProjectMenu from './ProjectMenu'
import { useT } from '../i18n'
import { useBusyWhile } from '../store/useBusy'

/** Saves the analysis set-up to a .json file and loads it back (view, metric, options, batch limits, comparison, calibration and section per file). */
export default function ConfigMenu() {
  const t = useT()
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  useBusyWhile(busy, t('busy.config'))

  const save = () => {
    const s = useStore.getState()
    const cfg = buildConfig(s)
    const d = new Date()
    const p = (n: number) => String(n).padStart(2, '0')
    const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
    downloadBlob(new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' }), `pysqa-config-${stamp}.json`)
    toast.success(t('pp.cfg.saved'))
  }

  const load = async (file: File) => {
    setBusy(true)
    try {
      const s = useStore.getState()
      const cfg = parseConfig(await file.text(), { spectrogram: s.spectrogramParams, spectrum: s.spectrumParams, envelope: s.envelopeParams })
      const { missing, calFailed } = await applyConfig(cfg)

      toast.success(t('pp.cfg.loaded'))
      if (cfg.migrated) toast.info(t('pp.cfg.migrated'))
      if (missing > 0) toast.info(t('pp.cfg.missing', { n: missing }))
      if (calFailed > 0) toast.error(t('pp.cfg.calFailed', { n: calFailed }))
    } catch (e) {
      const code = e instanceof ConfigError ? e.code : null
      toast.error(code ? t(`pp.cfg.err.${code}`) : t('pp.cfg.err.read'))
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const btn = 'flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs rounded bg-panel text-muted hover:text-white transition-colors disabled:opacity-40'
  return (
    <div className="space-y-3">
      <div className="flex gap-1">
        <button onClick={save} className={btn} title={t('pp.cfg.saveHelp')}>
          <Save size={13} aria-hidden="true" /> {t('pp.cfg.save')}
        </button>
        <button onClick={() => inputRef.current?.click()} disabled={busy} className={btn} title={t('pp.cfg.loadHelp')}>
          <FolderOpen size={13} aria-hidden="true" /> {t('pp.cfg.load')}
        </button>
      </div>
      <input
        ref={inputRef} type="file" accept=".json,application/json" className="hidden" aria-label={t('pp.cfg.load')}
        onChange={e => { const f = e.target.files?.[0]; if (f) void load(f) }}
      />
      <ProjectMenu />
    </div>
  )
}
