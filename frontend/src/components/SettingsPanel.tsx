/** The settings of this browser: a view of the menu of the header and of the phone menu (components/AppMenu.tsx). */
import { useT } from '../i18n'
import { usePrefs } from '../store/usePrefs'
import { useNotices } from '../store/useNotices'
import { useTours } from '../store/useTours'
import ThemeSwitch from './ThemeSwitch'
import LanguageSwitch from './LanguageSwitch'

function Seg<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { v: T; label: string }[]; onChange: (v: T) => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] uppercase tracking-wider text-muted">{label}</span>
      <div role="group" aria-label={label} className="seg seg-fill">
        {options.map((o) => (
          <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.label}</button>
        ))}
      </div>
    </div>
  )
}

export default function SettingsPanel({ menu }: { menu?: { wide: boolean; setWide: (w: boolean) => void } }) {
  const t = useT()
  const { motion, setMotion, startPage, setStartPage } = usePrefs()
  const nHidden = useNotices((s) => s.hidden.length + s.closed.length)
  const toursOff = useTours((s) => s.off)
  const nSeen = useTours((s) => s.seen.length)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] uppercase tracking-wider text-muted">{t('set.language')}</span>
        <LanguageSwitch className="seg-fill" />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] uppercase tracking-wider text-muted">{t('set.theme')}</span>
        <ThemeSwitch className="seg-fill" />
      </div>
      <div className="flex flex-col gap-1">
        <Seg label={t('set.motion')} value={motion} onChange={setMotion}
          options={[{ v: 'auto', label: t('set.motionAuto') }, { v: 'reduce', label: t('set.motionReduce') }]} />
        <p className="text-[11px] text-muted leading-snug">{t('set.motionHelp')}</p>
      </div>
      <Seg label={t('set.start')} value={startPage} onChange={setStartPage}
        options={[{ v: 'home', label: t('set.startHome') }, { v: 'post-processing', label: t('set.startPost') }]} />
      {menu && (      // the side menu exists from tablet up
        <Seg label={t('set.menu')} value={menu.wide ? 'wide' : 'narrow'} onChange={(v) => menu.setWide(v === 'wide')}
          options={[{ v: 'wide', label: t('set.menuWide') }, { v: 'narrow', label: t('set.menuNarrow') }]} />
      )}
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] uppercase tracking-wider text-muted">{t('set.notices')}</span>
        <button type="button" onClick={() => useNotices.getState().showHiddenAgain()} disabled={!nHidden} data-testid="set-notices"
          className="btn btn-ghost btn-sm justify-start border border-border disabled:opacity-50">
          {nHidden ? t('set.noticesShow', { n: nHidden }) : t('set.noticesNone')}
        </button>
      </div>
      <div className="flex flex-col gap-1.5">
        <Seg label={t('set.tours')} value={toursOff ? 'off' : 'auto'} onChange={(v) => useTours.getState().setOff(v === 'off')}
          options={[{ v: 'auto', label: t('set.toursAuto') }, { v: 'off', label: t('set.toursOff') }]} />
        <button type="button" onClick={() => useTours.getState().resetSeen()} disabled={!nSeen} data-testid="set-tours"
          className="btn btn-ghost btn-sm justify-start border border-border disabled:opacity-50">
          {nSeen ? t('set.toursReset', { n: nSeen }) : t('set.toursNone')}
        </button>
      </div>
      <p className="text-[11px] text-muted border-t border-border pt-3">{t('set.local')}</p>
    </div>
  )
}
