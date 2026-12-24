/** @type {import('tailwindcss').Config} */
const tok = (name) => `rgb(var(--c-${name}) / <alpha-value>)`

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // `sm` is "not a phone": 640 px wide and not a phone on its side (#347). The same limits are in src/utils/phone.ts and index.css.
      // `land` is only the phone on its side: wide enough for one-row controls, too short for two.
      screens: { sm: { raw: '(min-width: 1024px), (min-width: 640px) and (min-height: 480px)' }, land: { raw: '(min-width: 640px) and (max-width: 1023px) and (max-height: 479px)' } },
      // Every colour is a theme token (#56): its value is a CSS variable set in index.css, `:root` for the dark theme and
      // `html[data-theme=light]` for the light one, written as RGB channels so the opacity modifiers (bg-teal/15) keep working.
      // Add a colour here, not as a hex in a component, so both themes get it.
      colors: {
        dark:    tok('dark'),      // page background
        surface: tok('surface'),   // cards and panels
        panel:   tok('panel'),     // controls, inner boxes
        border:  tok('border'),
        field:   tok('field'),     // borders of controls
        teal:    tok('teal'),      // primary / time domain (a deeper teal in the light theme)
        orange:  tok('orange'),    // frequency domain
        // `amber` alone is the envelope colour; the shades are used for warnings and badges. The object replaces nothing:
        // Tailwind merges it into its own scale, so every shade used in the code must be listed here to follow the theme.
        amber: { DEFAULT: tok('amber'), 100: tok('amber-100'), 200: tok('amber-200'), 300: tok('amber-300'), 400: tok('amber-400'),
                 500: tok('amber-500'), 700: tok('amber-700'), 900: tok('amber-900') },
        muted:   tok('muted'),     // secondary text
        // Tailwind palettes the code uses for states and channels: only these shades, each a token so the light theme can deepen it
        red:    { 300: tok('red-300'), 400: tok('red-400'), 500: tok('red-500') },
        sky:    { 300: tok('sky-300'), 400: tok('sky-400'), 700: tok('sky-700'), 900: tok('sky-900') },
        blue:   { 300: tok('blue-300'), 400: tok('blue-400'), 500: tok('blue-500') },
        purple: { 300: tok('purple-300'), 400: tok('purple-400'), 700: tok('purple-700'), 900: tok('purple-900') },
        fg:      tok('fg'),        // main text (was text-white / slate-200)
        'fg-soft': tok('fg-soft'), // body text a step quieter
      },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
      // The root font is 13px (index.css), so Tailwind's rem-based text-xs would be 9.75px: too small to read.
      // A fixed 11px matches the text-[11px] used elsewhere.
      fontSize: { xs: ['11px', { lineHeight: '15px' }] },
      keyframes: {
        'glow-ring': {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(80,184,158,0.55)', borderColor: 'rgba(80,184,158,0.9)' },
          '50%':      { boxShadow: '0 0 0 10px rgba(80,184,158,0)',  borderColor: 'rgba(80,184,158,0.45)' },
        },
        'bob-up': {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%':      { transform: 'translateY(-5px)' },
        },
        'eq': {
          '0%, 100%': { transform: 'scaleY(0.35)' },
          '50%':      { transform: 'scaleY(1)' },
        },
      },
      animation: {
        'glow-ring': 'glow-ring 2s ease-in-out infinite',
        'bob-up':    'bob-up 1.6s ease-in-out infinite',
        'eq':        'eq 0.9s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
