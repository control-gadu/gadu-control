import type { Config } from "tailwindcss";

/**
 * CrediControl — sistema "Libreta".
 * Todos los colores se resuelven contra las variables CSS de globals.css para
 * que el modo oscuro funcione sin duplicar clases.
 */
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/lib/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        paper: v("paper"),
        surface: {
          DEFAULT: v("surface"),
          2: v("surface-2"),
        },
        ink: {
          DEFAULT: v("ink"),
          2: v("ink-2"),
          3: v("ink-3"),
        },
        line: {
          DEFAULT: v("line"),
          strong: v("line-strong"),
        },
        accent: {
          DEFAULT: v("accent"),
          ink: v("accent-ink"),
          soft: v("accent-soft"),
        },
        brand: {
          DEFAULT: v("brand"),
          ink: v("brand-ink"),
          soft: v("brand-soft"),
        },
        night: v("night"),
        lime: v("lime"),
        warning: v("warning"),
        amber: {
          DEFAULT: v("amber"),
          soft: v("amber-soft"),
        },
        danger: {
          DEFAULT: v("danger"),
          soft: v("danger-soft"),
        },
        success: {
          DEFAULT: v("success"),
          soft: v("success-soft"),
        },

        /* Compatibilidad con utilidades heredadas mientras se migra la UI */
        background: v("paper"),
        foreground: v("ink"),
        card: v("surface"),
        border: v("line"),
        input: v("line"),
        ring: v("accent"),
        primary: {
          DEFAULT: v("accent"),
          foreground: v("surface"),
        },
        secondary: {
          /* Fase E1: paleta secundaria real (antes apuntaba a surface-2).
             Triada equivalente a la del acento: relleno, suave y texto AA. */
          DEFAULT: v("secondary"),
          soft: v("secondary-soft"),
          ink: v("secondary-ink"),
          foreground: v("secondary-ink"),
        },
        muted: {
          DEFAULT: v("surface-2"),
          foreground: v("ink-3"),
        },
        destructive: {
          DEFAULT: v("danger"),
          foreground: v("surface"),
        },
      },
      fontFamily: {
        sans: [
          "var(--font-sans)",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "sans-serif",
        ],
        display: ["var(--font-display)", "Georgia", "Times New Roman", "serif"],
      },
      fontSize: {
        display: [
          "clamp(2.6rem, 7vw, 4.25rem)",
          { lineHeight: "0.95", letterSpacing: "-0.035em", fontWeight: "600" },
        ],
        "display-sm": [
          "clamp(2rem, 4.5vw, 2.75rem)",
          { lineHeight: "1", letterSpacing: "-0.03em", fontWeight: "600" },
        ],
        title: [
          "1.75rem",
          { lineHeight: "1.1", letterSpacing: "-0.025em", fontWeight: "600" },
        ],
        h2: [
          "1.125rem",
          { lineHeight: "1.3", letterSpacing: "-0.012em", fontWeight: "600" },
        ],
        body: ["0.9375rem", { lineHeight: "1.55" }],
        sm: ["0.8125rem", { lineHeight: "1.45" }],
        micro: ["0.6875rem", { lineHeight: "1.3", letterSpacing: "0.12em" }],
      },
      borderRadius: {
        xs: "var(--r-xs)",
        sm: "var(--r-sm)",
        md: "var(--r-md)",
        lg: "var(--r-lg)",
        xl: "var(--r-xl)",
      },
      boxShadow: {
        paper: "var(--shadow-paper)",
        sheet: "var(--shadow-sheet)",
        /* Fase 0 soft-UI: sólo tienen efecto con `data-neu="on"`. */
        neu: "var(--neu-raised)",
        "neu-inset": "var(--neu-inset)",
        "neu-flat": "var(--neu-flat)",
      },
      maxWidth: {
        content: "1200px",
        prose: "68ch",
      },
      transitionTimingFunction: {
        paper: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      },
      keyframes: {
        rise: {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        rise: "rise 260ms cubic-bezier(0.2,0.8,0.2,1) both",
      },
    },
  },
  plugins: [],
};

export default config;
