import type { Config } from "tailwindcss";
export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#202722", paper: "#F7F8F6", panel: "#FFFFFF", line: "#E1E6E2",
        marigold: "#A34F36", scale: "#47745C", change: "#916B31", stop: "#A4463B", muted: "#68716B",
      },
      fontFamily: { display: ["var(--font-display)", "sans-serif"], body: ["var(--font-body)", "sans-serif"] },
    },
  },
  plugins: [],
} satisfies Config;
