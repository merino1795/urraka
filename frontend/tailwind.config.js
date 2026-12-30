/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        canvas: {
          DEFAULT: '#080B10',
          subtle: '#0C1017',
        },
        surface: {
          1: '#0F141D',
          2: '#141B27',
          3: '#1B2434',
          hover: '#1F2A3D',
        },
        line: {
          subtle: 'rgba(148, 163, 184, 0.08)',
          DEFAULT: 'rgba(148, 163, 184, 0.14)',
          strong: 'rgba(148, 163, 184, 0.24)',
        },
        accent: {
          DEFAULT: '#22D3EE',
          muted: '#0891B2',
          soft: 'rgba(34, 211, 238, 0.10)',
        },
      },
      boxShadow: {
        'panel': '0 1px 0 0 rgba(255, 255, 255, 0.03) inset, 0 14px 36px -18px rgba(0, 0, 0, 0.65)',
        'elevated': '0 1px 0 0 rgba(255, 255, 255, 0.05) inset, 0 28px 68px -20px rgba(0, 0, 0, 0.8)',
        'control': '0 1px 2px rgba(0, 0, 0, 0.35), 0 1px 0 rgba(255, 255, 255, 0.04) inset',
        'accent-ring': '0 0 0 1px rgba(34, 211, 238, 0.30), 0 8px 24px -10px rgba(34, 211, 238, 0.28)',
      },
      keyframes: {
        'reveal-up': {
          '0%': { opacity: '0', transform: 'translateY(16px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'reveal-fade': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        'drawer-in': {
          '0%': { opacity: '0', transform: 'translateX(26px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        'modal-in': {
          '0%': { opacity: '0', transform: 'translateY(14px) scale(0.975)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'toast-slide': {
          '0%': { opacity: '0', transform: 'translateY(18px) scale(0.97)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
      },
      animation: {
        'reveal-up': 'reveal-up 0.72s cubic-bezier(0.16, 1, 0.3, 1) both',
        'reveal-fade': 'reveal-fade 0.48s cubic-bezier(0.16, 1, 0.3, 1) both',
        'drawer-in': 'drawer-in 0.56s cubic-bezier(0.16, 1, 0.3, 1) both',
        'modal-in': 'modal-in 0.46s cubic-bezier(0.16, 1, 0.3, 1) both',
        'toast-slide': 'toast-slide 0.5s cubic-bezier(0.16, 1, 0.3, 1) both',
      },
      transitionTimingFunction: {
        spring: 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
    },
  },
  plugins: [],
};
