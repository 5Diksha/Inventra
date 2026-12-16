/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Plus Jakarta Sans', 'system-ui', 'sans-serif'],
        display: ['Plus Jakarta Sans', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
      colors: {
        earthy: {
          cream: '#FAF6EE',
          beige: '#EFE5D6',
          sand: '#E6D6C1',
          camel: '#C39A6B',
          mocha: '#7C5234',
          coffee: '#4A3121',
          chocolate: '#241812',
          taupe: '#7B6553',
          terracotta: '#B66448',
          gold: '#C29648',
          sage: '#647B57',
        },
      },
      boxShadow: {
        glass: 'var(--glass-shadow)',
        'glass-hover': 'var(--glass-shadow-hover)',
        'glow-warm': 'var(--cta-shadow)',
      },
      animation: {
        'float-slow': 'floatSlow 18s ease-in-out infinite',
        'float-slower': 'floatSlower 24s ease-in-out infinite',
        shimmer: 'shimmer 1.8s linear infinite',
      },
      keyframes: {
        floatSlow: {
          '0%, 100%': { transform: 'translate3d(0, 0, 0) scale(1)' },
          '50%': { transform: 'translate3d(22px, -16px, 0) scale(1.05)' },
        },
        floatSlower: {
          '0%, 100%': { transform: 'translate3d(0, 0, 0) scale(1)' },
          '50%': { transform: 'translate3d(-24px, 18px, 0) scale(1.06)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
    },
  },
  plugins: [],
}
