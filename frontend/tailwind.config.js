/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        dark:    '#0f1923',
        surface: '#151f2b',
        panel:   '#1c2a38',
        border:  '#2b3c50',
        field:   '#55728d',
        teal:    '#50b89e',
        orange:  '#ed693b',
        // `amber` alone is the envelope colour; the shades (amber-300 ... amber-900, the Tailwind scale) are used for warnings and badges.
        // A plain string here would replace the whole scale and silently drop every amber-NNN class.
        amber: { DEFAULT: '#ffa94d', 300: '#fcd34d', 400: '#fbbf24', 500: '#f59e0b', 700: '#b45309', 900: '#78350f' },
        muted:   '#8ab4c9',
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
