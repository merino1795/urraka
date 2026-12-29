/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        cyber: {
          950: '#050914',
          900: '#0b1224',
          800: '#131d36',
          700: '#1e2c4f',
        },
      },
    },
  },
  plugins: [],
};
