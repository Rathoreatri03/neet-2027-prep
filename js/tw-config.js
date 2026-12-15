// Tailwind Play CDN config (kept in a file so the CSP can forbid inline scripts).
tailwind.config = {
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      colors: {
        ink: { 950: '#0b0f1e', 900: '#111629', 850: '#151b31', 800: '#1b2240', 700: '#262f55' },
        brand: { 300: '#c4b5fd', 400: '#a78bfa', 500: '#8b5cf6', 600: '#7c3aed', 700: '#6d28d9' },
        phy: { 300: '#7dd3fc', 400: '#38bdf8', 500: '#0ea5e9' },
        chem: { 300: '#fcd34d', 400: '#fbbf24', 500: '#f59e0b' },
        bio: { 300: '#6ee7b7', 400: '#34d399', 500: '#10b981' },
      },
      boxShadow: {
        glow: '0 10px 40px -10px rgba(139,92,246,.55)',
      },
    },
  },
};
