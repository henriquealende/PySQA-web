import { useMemo } from 'react'
import { useTheme } from '../store/usePrefs'
import { themeColorFn } from '../utils/chartTheme'

/** A chart colour for HTML in the theme drawn now (#56): `const tc = useThemeColor(); style={{ color: tc(C_TEAL) }}`. */
export function useThemeColor() {
  const theme = useTheme()
  return useMemo(() => themeColorFn(theme), [theme])
}
