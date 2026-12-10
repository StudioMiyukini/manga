/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#14110f',
        washi: '#f6f3ec',
        sumi: '#1c1a17',
        vermilion: { DEFAULT: '#d1453b', 600: '#b8382f' },
      },
      fontFamily: {
        display: ['"Zen Kaku Gothic New"', 'system-ui', 'sans-serif'],
        body: ['"Inter"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
