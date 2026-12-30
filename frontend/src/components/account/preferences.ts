/** The preferences that can go to the account: theme, language and start page. */
import { usePrefs } from '../../store/usePrefs'
import { useLang } from '../../i18n'
import type { SyncedPrefs } from '../../utils/accountItems'

export function localPrefs(): SyncedPrefs {
  const p = usePrefs.getState()
  return { theme: p.theme, language: useLang.getState().lang, startPage: p.startPage }
}

export function applyPrefs(p: Partial<SyncedPrefs>): void {
  if (p.theme) usePrefs.getState().setTheme(p.theme)
  if (p.startPage) usePrefs.getState().setStartPage(p.startPage)
  if (p.language) useLang.getState().setLang(p.language)
}
