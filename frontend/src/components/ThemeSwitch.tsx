import clsx from 'clsx'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useT } from '../i18n'
import { usePrefs, type ThemePref } from '../store/usePrefs'

const OPTIONS: { v: ThemePref; key: string; Icon: typeof Sun }[] = [
  { v: 'system', key: 'set.themeSystem', Icon: Monitor },
  { v: 'light', key: 'set.themeLight', Icon: Sun },
  { v: 'dark', key: 'set.themeDark', Icon: Moon },
]

/** Light / dark theme (#56): in Settings and in the phone menu, never in the header bar. */
export default function ThemeSwitch({ className }: { className?: string }) {
  const t = useT()
  const theme = usePrefs((s) => s.theme)
  const setTheme = usePrefs((s) => s.setTheme)
  return (
    <div role="group" aria-label={t('set.theme')} className={clsx('seg', className)} data-testid="theme-switch">
      {OPTIONS.map(({ v, key, Icon }) => (
        <button key={v} type="button" aria-pressed={theme === v} onClick={() => setTheme(v)}>
          <Icon size={13} aria-hidden="true" />{t(key)}
        </button>
      ))}
    </div>
  )
}
