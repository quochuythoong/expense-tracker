import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        cream: "rgb(var(--c-cream) / <alpha-value>)",
        ink: "rgb(var(--c-ink) / <alpha-value>)",
        muted: "rgb(var(--c-muted) / <alpha-value>)",
        line: "rgb(var(--c-line) / <alpha-value>)",
        surface: "rgb(var(--c-surface) / <alpha-value>)",
        edge: "rgb(var(--c-edge) / <alpha-value>)",
        roseEdge: "rgb(var(--c-rose-edge) / <alpha-value>)",
        onInk: "rgb(var(--c-on-ink) / <alpha-value>)",
        pastelSage: "rgb(var(--c-sage) / <alpha-value>)",
        pastelBlue: "rgb(var(--c-blue) / <alpha-value>)",
        pastelPeach: "rgb(var(--c-peach) / <alpha-value>)",
        pastelLavender: "rgb(var(--c-lavender) / <alpha-value>)",
        pastelRose: "rgb(var(--c-rose) / <alpha-value>)",
      },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          "SF Pro Text",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
      },
    },
  },
  plugins: [],
};

export default config;
