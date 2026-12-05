import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: {
          base: "#0A0B0E",
          raised: "#121318",
          overlay: "#1A1C23",
          hover: "#22242C",
        },
        border: {
          subtle: "#23242B",
          DEFAULT: "#2E303A",
          strong: "#3D404D",
        },
        text: {
          primary: "#F2F3F5",
          secondary: "#A6A9B4",
          muted: "#6B6E7B",
        },
        accent: {
          DEFAULT: "#6C5CE7",
          hover: "#7C6EF0",
          muted: "#2A2550",
        },
        success: "#2ECC71",
        warning: "#F5A623",
        danger: "#F15A5A",
        info: "#4A9EFF",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains-mono)", "monospace"],
      },
      borderRadius: {
        xl: "14px",
        "2xl": "20px",
      },
      boxShadow: {
        card: "0 1px 2px rgba(0,0,0,0.4), 0 8px 24px -8px rgba(0,0,0,0.5)",
        "card-hover":
          "0 2px 4px rgba(0,0,0,0.5), 0 12px 32px -8px rgba(108,92,231,0.25)",
        glow: "0 0 0 1px rgba(108,92,231,0.4), 0 0 24px rgba(108,92,231,0.25)",
      },
      backgroundImage: {
        "gradient-radial": "radial-gradient(var(--tw-gradient-stops))",
        "noise-gradient":
          "linear-gradient(145deg, rgba(108,92,231,0.08), rgba(10,11,14,0) 60%)",
      },
      animation: {
        "fade-in": "fadeIn 0.2s ease-out",
        "slide-up": "slideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1)",
        "pulse-dot": "pulseDot 1.6s ease-in-out infinite",
      },
      keyframes: {
        fadeIn: { from: { opacity: "0" }, to: { opacity: "1" } },
        slideUp: {
          from: { opacity: "0", transform: "translateY(8px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        pulseDot: {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.4" },
        },
      },
    },
  },
  plugins: [],
};

export default config;
