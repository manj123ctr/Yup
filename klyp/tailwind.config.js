/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 950: '#0B0B0D', 900: '#111114', 850: '#16161A', 800: '#1B1B20', 750: '#212127', 700: '#2A2A31', 600: '#3A3A43', 500: '#55555F' },
        fg: { DEFAULT: '#F3F3F5', muted: '#A1A1AB', faint: '#6E6E79' },
        volt: { DEFAULT: '#8A6BFF', soft: '#8A6BFF26', ink: '#B9A8FF', deep: '#5B3FD9' },
        danger: '#FF5A5F',
        clip: { video: '#24242B', audio: '#14302B', wave: '#5CCFAE', text: '#2C2340', textline: '#B9A8FF', fx: '#3A2A1A' },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: { '2xs': ['10px', '14px'], xs: ['11.5px', '16px'], sm: ['13px', '18px'], base: ['14.5px', '21px'] },
      transitionTimingFunction: { out: 'cubic-bezier(.2,.8,.2,1)' },
      keyframes: {
        'sheet-in': { from: { transform: 'translateY(16px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
      },
      animation: { 'sheet-in': 'sheet-in .22s cubic-bezier(.2,.8,.2,1)', 'fade-in': 'fade-in .18s ease-out' },
    },
  },
  plugins: [],
};
