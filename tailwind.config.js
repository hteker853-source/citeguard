export default {
  darkMode: 'class',
  safelist: [{ pattern: /^(bar|s)-(VERIFIED|MISMATCH|HALLUCINATED|NOT_FOUND|RETRACTED|UNABLE_TO_VERIFY)$/ }],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        serif: ['Georgia', 'Cambria', 'Times New Roman', 'serif'],
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};
