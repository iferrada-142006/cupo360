/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        petrol: { 950: '#0a2a33', 900: '#0f3d4a', 800: '#14505f', 700: '#1a6577', 100: '#e3f0f3', 50: '#f1f7f9' },
        teal2: { 700: '#0f766e', 600: '#0d9488', 100: '#ccfbf1', 50: '#f0fdfa' },
        lab: { 700: '#5b21b6', 600: '#6d28d9', 100: '#ede9fe', 50: '#f5f3ff' },
      },
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'] },
    },
  },
  plugins: [],
}
