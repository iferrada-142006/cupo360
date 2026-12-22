/** @type {import('tailwindcss').Config} */
const v = (n) => `var(--${n})`
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    fontSize: {
      xs: ['12px', '16px'], sm: ['14px', '20px'], base: ['16px', '24px'],
      xl: ['20px', '28px'], '3xl': ['28px', '34px'], '5xl': ['40px', '44px'],
    },
    extend: {
      colors: {
        fondo: v('fondo'), superficie: v('superficie'), linea: v('linea'), 'borde-control': v('borde-control'),
        tinta: v('tinta'), 'tinta-2': v('tinta-2'), petroleo: v('petroleo'), 'petroleo-texto': v('petroleo-texto'),
        accion: v('accion'), 'accion-hover': v('accion-hover'), 'accion-claro': v('accion-claro'), 'peligro-hover': v('peligro-hover'), peligro: v('peligro'), 'peligro-fondo': v('peligro-fondo'),
        cupo: { DEFAULT: v('cupo-bg'), fg: v('cupo-fg'), borde: v('cupo-borde') },
        est: {
          'agendada-fg': v('est-agendada-fg'), 'agendada-bg': v('est-agendada-bg'),
          'confirmada-fg': v('est-confirmada-fg'), 'confirmada-bg': v('est-confirmada-bg'),
          'llego-fg': v('est-llego-fg'), 'llego-bg': v('est-llego-bg'),
          'atendida-fg': v('est-atendida-fg'), 'atendida-bg': v('est-atendida-bg'),
          'noasistio-fg': v('est-noasistio-fg'), 'noasistio-bg': v('est-noasistio-bg'),
          'cancelada-fg': v('est-cancelada-fg'), 'cancelada-bg': v('est-cancelada-bg'),
          'riesgo-fg': v('est-riesgo-fg'), 'riesgo-bg': v('est-riesgo-bg'),
          'lab-fg': v('est-lab-fg'), 'lab-bg': v('est-lab-bg'),
        },
      },
      fontFamily: { sans: ['"Atkinson Hyperlegible Next Variable"', 'system-ui', 'sans-serif'] },
      borderRadius: { tag: '4px', control: '8px', panel: '12px' },
      boxShadow: { flota: '0 8px 24px -6px rgba(18,38,43,.22), 0 2px 6px rgba(18,38,43,.10)' },
      keyframes: {
        'panel-in': { from: { transform: 'translateX(24px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'pop-in': { from: { transform: 'translateY(8px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        'slot-fill': { '0%': { transform: 'scale(.96)' }, '60%': { transform: 'scale(1.03)' }, '100%': { transform: 'scale(1)' } },
        'next-up': { from: { transform: 'translateY(14px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
      },
      animation: {
        'panel-in': 'panel-in .2s ease-out', 'fade-in': 'fade-in .15s ease-out', 'pop-in': 'pop-in .18s ease-out',
        'slot-fill': 'slot-fill .45s ease-out', 'next-up': 'next-up .25s ease-out',
      },
    },
  },
  plugins: [],
}
