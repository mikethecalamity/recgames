import type { Metadata, Viewport } from "next";
import { PressBuzz } from "@/components/press-buzz";
import { UpdateWatcher } from "@/components/update-watcher";
import { SiteFooter } from "@/components/site-footer";
import { SITE, SITE_DESCRIPTION, SITE_TAGLINE } from "@/lib/seo";
import "./globals.css";

export const metadata: Metadata = {
  // Every page: "RecGames - <page>"; the home page has its own full title
  metadataBase: new URL(SITE),
  title: { default: `RecGames: ${SITE_TAGLINE}`, template: "RecGames - %s" },
  description: SITE_DESCRIPTION,
  applicationName: "RecGames",
  openGraph: { siteName: "RecGames", type: "website", locale: "en_US" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

/**
 * Runs before the page paints, so there's no flash of the wrong theme:
 * the saved choice (light / dark), or the device's setting when it's "system".
 */
const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("theme");var d=t==="dark"||((!t||t==="system")&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <SiteFooter />
        <UpdateWatcher />
        <PressBuzz />
      </body>
    </html>
  );
}
