/**
 * The sign-in button of a provider, after its branding guidance (colours, border, logo and wording), in light and dark. Both have
 * one shape, height and alignment. The logos
 * are drawn here (nothing is asked from a third party); the text uses the page's font, not the provider's.
 */
import clsx from 'clsx'
import { useT } from '../../i18n'
import { useTheme } from '../../store/usePrefs'
import type { ProviderId } from '../../utils/account'

const STYLE: Record<ProviderId, Record<'light' | 'dark', React.CSSProperties>> = {
  google: {
    light: { background: '#ffffff', color: '#1f1f1f', borderColor: '#747775' },
    dark: { background: '#131314', color: '#e3e3e3', borderColor: '#8e918f' },
  },
  microsoft: {
    light: { background: '#ffffff', color: '#5e5e5e', borderColor: '#8c8c8c' },
    dark: { background: '#2f2f2f', color: '#ffffff', borderColor: '#2f2f2f' },
  },
}

// not yet usable: the text and the border go grey, the logos keep their colours (the brands do not allow altering them)
const OFF: Record<ProviderId, Record<'light' | 'dark', React.CSSProperties>> = {
  google: { light: { color: '#8a8d91', borderColor: '#dadce0' }, dark: { color: '#7c7f83', borderColor: '#3c4043' } },
  microsoft: { light: { color: '#949494', borderColor: '#dddddd' }, dark: { color: '#8c8c8c', borderColor: '#454545' } },
}

const LOGO: Record<ProviderId, React.ReactNode> = {
  google: (
    <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  ),
  microsoft: (
    <svg viewBox="0 0 21 21" width="21" height="21" aria-hidden="true">
      <path fill="#F25022" d="M1 1h9v9H1z" /><path fill="#7FBA00" d="M11 1h9v9h-9z" />
      <path fill="#00A4EF" d="M1 11h9v9H1z" /><path fill="#FFB900" d="M11 11h9v9h-9z" />
    </svg>
  ),
}

export default function ProviderButton({ provider, disabled, onClick }: { provider: ProviderId; disabled: boolean; onClick: () => void }) {
  const t = useT()
  const theme = useTheme()
  return (
    <button type="button" disabled={disabled} onClick={onClick} data-testid={`sign-in-${provider}`} style={{ ...STYLE[provider][theme], ...(disabled ? OFF[provider][theme] : null) }}
      className={clsx('flex w-full items-center justify-center h-11 px-3 border rounded text-sm font-semibold transition-colors',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:cursor-not-allowed')}>
      {/* a block of one width, so both logos and both texts start at the same places */}
      <span className="flex w-[14.5rem] items-center gap-3">
        <span className="flex w-5 shrink-0 justify-center">{LOGO[provider]}</span>
        <span>{t(`acc.provider.${provider}`)}</span>
      </span>
    </button>
  )
}
