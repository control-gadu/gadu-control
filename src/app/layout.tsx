import type { Metadata, Viewport } from "next";
import "./globals.css";
import { displayFont, sansFont } from "@/lib/fonts";
import { MARCA, urlPublica } from "@/lib/marca";
import { scriptArranqueTema } from "@/lib/temaArranque";
import { AppShell } from "@/components/layout/app-shell";
import { ToastProvider } from "@/components/ui/toast";
import { PwaRegistration } from "@/components/common/PwaRegistration";
import { DbBlockedNotice } from "@/components/common/DbBlockedNotice";
import { LoadingProvider, GlobalLoadingIndicator } from "@/components/layout/GlobalLoading";

/**
 * Script anti-flash: se ejecuta antes del primer paint.
 *
 * Resuelve modo (`cc-tema`: light | dark | system, default claro), paleta
 * (`cc-tema-color`, migrando alias viejos) y los aplica en <html>. Se genera
 * desde `src/lib/paletas.ts` (vía `scriptArranqueTema`), así agregar una paleta
 * no exige tocar este archivo.
 *
 * No toca `data-neu`: el relieve queda apagado por defecto y sólo el piloto lo
 * enciende. Debe mantenerse en sintonía con `useTheme` (theme-toggle.tsx).
 */
const themeScript = scriptArranqueTema();

export const metadata: Metadata = {
  metadataBase: new URL(MARCA.siteUrl),
  title: `${MARCA.nombre} — Catálogo, landing y control de ventas`,
  description:
    "GADU Control: catálogo público, landing page del comercio, ventas a crédito, cuotas, clientes y balance. Funciona sin conexión.",
  applicationName: MARCA.nombre,
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/icon-192x192.png", type: "image/png", sizes: "192x192" },
      { url: "/icons/icon-512x512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        type: "image/png",
        sizes: "180x180",
      },
    ],
    shortcut: "/favicon.ico",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: MARCA.nombre,
  },
  openGraph: {
    type: "website",
    locale: "es_AR",
    siteName: MARCA.nombre,
    title: `${MARCA.nombre} — Catálogo, landing y control de ventas`,
    description:
      "Publicá tu catálogo y tu landing page, cobrá cuotas y controlá tu comercio desde el celular.",
    images: [
      {
        url: urlPublica(MARCA.logoCompartir),
        type: "image/jpeg",
        width: 1200,
        height: 630,
        alt: `${MARCA.nombre} — Catálogo, landing y control de ventas`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${MARCA.nombre} — Catálogo, landing y control de ventas`,
    description:
      "Publicá tu catálogo y tu landing page, cobrá cuotas y controlá tu comercio desde el celular.",
    images: [urlPublica(MARCA.logoCompartir)],
  },
  formatDetection: {
    telephone: false,
    email: false,
    address: false,
    date: false,
  },
};

export const viewport: Viewport = {
  themeColor: "#2D4FE3",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es-AR"
      suppressHydrationWarning
      data-tema="libreta"
      data-neu="off"
      className={`${displayFont.variable} ${sansFont.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh bg-paper text-ink antialiased">
        <LoadingProvider>
          <ToastProvider>
            <AppShell>{children}</AppShell>
          </ToastProvider>
          <PwaRegistration />
          <DbBlockedNotice />
          <GlobalLoadingIndicator />
        </LoadingProvider>
      </body>
    </html>
  );
}
