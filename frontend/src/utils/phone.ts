// What the interface calls a phone: a narrow window, or a short one (a phone on its side, #347: with the side panels of the desktop there was
// no room left for the chart). The same limits are the `sm` breakpoint of tailwind.config.js and the media queries of index.css.
export const PHONE = '(max-width: 639px), (max-width: 1023px) and (max-height: 479px)'
export const isPhone = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE).matches
