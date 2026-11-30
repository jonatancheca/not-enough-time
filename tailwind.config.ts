import type { Config } from 'tailwindcss'
import colors from 'tailwindcss/colors'
import plugin from 'tailwindcss/plugin'

// Keep foregrounds, surfaces and borders independent, including hover and focus variants.
const darkVariables: Record<string, string> = {}
function palette(role: string, pairs: Record<string, [string, string]>) {
  return Object.fromEntries(Object.entries(pairs).map(([shade, [light, dark]]) => {
    const variable = `--${role}-${shade}`
    darkVariables[variable] = dark
    return [shade, `var(${variable}, ${light})`]
  }))
}

const backgrounds = palette('surface', {
  'white': [colors.white, '#182231'],
  'slate-50': [colors.slate[50], '#101824'],
  'slate-100': [colors.slate[100], '#273548'],
  'slate-950': [colors.slate[950], '#374b64'],
  'slate-800': [colors.slate[800], '#445670'],
  'red-50': [colors.red[50], '#37242d'],
  'red-100': [colors.red[100], '#4a2935'],
  'amber-50': [colors.amber[50], '#352b1d'],
  'emerald-50': [colors.emerald[50], '#13382e'],
  'sky-50': [colors.sky[50], '#162f40'],
  'violet-50': [colors.violet[50], '#312540']
})
const foregrounds = palette('ink', {
  'slate-500': [colors.slate[500], '#adbdce'],
  'slate-600': [colors.slate[600], '#c2cedb'],
  'slate-700': [colors.slate[700], '#d4deea'],
  'slate-800': [colors.slate[800], '#e2e8f0'],
  'slate-950': [colors.slate[950], '#f4f7fa'],
  'gray-500': [colors.gray[500], '#adbdce'],
  'red-500': [colors.red[500], '#fb8795'],
  'red-600': [colors.red[600], '#ff9ca6'],
  'red-700': [colors.red[700], '#ffadb6'],
  'red-800': [colors.red[800], '#ffc1c8'],
  'amber-800': [colors.amber[800], colors.amber[200]],
  'amber-900': [colors.amber[900], colors.amber[100]],
  'emerald-800': [colors.emerald[800], colors.emerald[200]],
  'emerald-900': [colors.emerald[900], colors.emerald[100]],
  'sky-600': [colors.sky[600], colors.sky[300]],
  'sky-900': [colors.sky[900], colors.sky[100]],
  'violet-800': [colors.violet[800], colors.violet[200]]
})
const borders = palette('line', {
  'DEFAULT': [colors.gray[200], '#43536a'],
  'slate-100': [colors.slate[100], '#344357'],
  'slate-200': [colors.slate[200], '#43536a'],
  'slate-300': [colors.slate[300], '#718199'],
  'slate-950': [colors.slate[950], '#91a5bd'],
  'red-200': [colors.red[200], '#824a58'],
  'amber-200': [colors.amber[200], '#715939'],
  'emerald-200': [colors.emerald[200], '#386658'],
  'emerald-300': [colors.emerald[300], '#4f806e'],
  'sky-200': [colors.sky[200], '#3c647a'],
  'violet-200': [colors.violet[200], '#66507c']
})

export default {
  content: [
    './app/components/**/*.{vue,js,ts}',
    './app/layouts/**/*.vue',
    './app/pages/**/*.vue',
    './app/app.vue'
  ],
  theme: {
    extend: {
      backgroundColor: backgrounds,
      textColor: foregrounds,
      borderColor: borders,
      divideColor: borders,
      textDecorationColor: borders,
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif']
      },
      boxShadow: {
        soft: '0 18px 60px rgba(15, 23, 42, 0.08)'
      }
    }
  },
  plugins: [
    plugin(({ addBase }) => {
      addBase({
        ':root[data-theme="dark"]': darkVariables,
        '@media (prefers-color-scheme: dark)': { ':root:not([data-theme="light"])': darkVariables }
      })
    })
  ]
} satisfies Config
