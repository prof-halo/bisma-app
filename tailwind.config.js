/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        blush: { 50: "#FDF5F6", 100: "#FBEDEF", 200: "#F6DCE0", 300: "#EDBFC6", 400: "#D9A3AB", 500: "#C98A93", 600: "#B76E79", 700: "#9A5762", 800: "#7A444D" },
        cream: { 50: "#FFFDF9", 100: "#FBF6EF", 200: "#F4EBDD", 300: "#EADBC8" },
        cocoa: { 400: "#A88B7D", 500: "#8B6B5C", 600: "#6F5347", 700: "#5A3E36" },
        ink: { DEFAULT: "#2E2A2B", soft: "#5F5759", faint: "#8E8587" },
      },
      fontFamily: { sans: ["Inter", "system-ui", "sans-serif"], serif: ["'Playfair Display'", "Georgia", "serif"] },
      boxShadow: { card: "0 1px 2px rgba(46,42,43,.04), 0 4px 16px rgba(183,110,121,.06)" },
    },
  },
  plugins: [],
};
