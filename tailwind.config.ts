import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        cream: "#F8F7F2",
        ink: "#2D3142",
        muted: "#8A8F9C",
        line: "#ECEAE4",
        pastelSage: "#DCE8DC",
        pastelBlue: "#D9E8F3",
        pastelPeach: "#F9E7C8",
        pastelLavender: "#E8DDF0",
        pastelRose: "#F5DCDC",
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
