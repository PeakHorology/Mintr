import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Script from "next/script";
import "./globals.css";
import { tabletLayoutBootScript } from "@/lib/tabletLayout";
import { MacShell } from "@/components/MacShell";

// Vendored rather than fetched so the desktop build and an offline browser session
// render identically. Inter is SIL OFL 1.1; see fonts/Inter-LICENSE.txt.
const interVariable = localFont({
  src: "./fonts/Inter-Variable-latin.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-peak-ui",
});

export const metadata: Metadata = {
  title: "Mintr",
  description: "Mintr — build shapes, cut holes, and export models locally",
  applicationName: "Mintr",
  authors: [{ name: "PeakHorologyLLC" }],
  creator: "PeakHorologyLLC",
  publisher: "PeakHorologyLLC",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "assets/mintr/mintr-square.png", type: "image/png" },
    ],
    apple: "assets/mintr/mintr-square.png",
    shortcut: "assets/mintr/mintr-square.png",
  },
};

// On a tablet, pinching belongs to the 3D view. Without this the whole app zooms instead,
// and tapping a small text field zooms the page in and leaves it there.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  // Lets the iPad app read how much room the status bar and home bar take (env(safe-area-inset-*)).
  viewportFit: "cover",
};

// Light or dark as chosen; with no choice (or Automatic), whatever the device is set to.
// Keep in step with resolveUiTheme in lib/uiTheme.ts.
const themeBootScript = `(function(){try{var t=localStorage.getItem("peakcad:uiTheme")||localStorage.getItem("sketchForge.theme");var auto=t!=="light"&&t!=="dark";var dark=auto?!!(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches):t==="dark";if(dark){document.documentElement.dataset.theme="dark";document.documentElement.style.colorScheme="dark";}else{document.documentElement.style.colorScheme="light";}var w=window.peakcadWindow;if(w&&w.setTheme)w.setTheme(auto?"system":dark?"dark":"light");}catch(e){document.documentElement.style.colorScheme="light";}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={interVariable.variable} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <Script id="peakcad-theme-boot" strategy="beforeInteractive">
          {themeBootScript}
        </Script>
        <Script id="mintr-tablet-boot" strategy="beforeInteractive">
          {tabletLayoutBootScript}
        </Script>
        <MacShell />
        {children}
      </body>
    </html>
  );
}
