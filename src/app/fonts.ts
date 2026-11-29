import localFont from 'next/font/local'

// Same Inter / Merriweather / Cormorant Garamond latin files next/font/google
// was embedding. Self-hosted so Railway `next build` does not fetch Google
// Fonts (that fetch was failing turbopack: "queries have exactly one entry").

export const inter = localFont({
  src: './font-files/inter-latin.woff2',
  weight: '100 900',
  style: 'normal',
  variable: '--font-sans',
  display: 'swap',
  fallback: ['system-ui', 'sans-serif'],
})

export const merriweather = localFont({
  src: [
    {
      path: './font-files/merriweather-latin.woff2',
      weight: '300 900',
      style: 'normal',
    },
    {
      path: './font-files/merriweather-latin-italic.woff2',
      weight: '300 900',
      style: 'italic',
    },
  ],
  variable: '--font-serif',
  display: 'swap',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
})

export const cormorant = localFont({
  src: './font-files/cormorant-garamond-latin.woff2',
  weight: '300 700',
  style: 'normal',
  variable: '--font-brand',
  display: 'swap',
  fallback: ['Georgia', 'serif'],
})

export const fontVariables = `${inter.variable} ${merriweather.variable} ${cormorant.variable}`
