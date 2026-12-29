import type { Metadata, Viewport } from "next";
import { Frank_Ruhl_Libre, Heebo } from "next/font/google";
import { ToastProvider } from "@/components/ui/toaster";
import { VisitTracker } from "@/components/VisitTracker";
import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { PushPrompt } from "@/components/staff/marketing/PushPrompt";
import { StoreModeProvider } from "@/context/StoreModeContext";
import { SystemSettingsProvider } from "@/context/SystemSettingsContext";
import "./globals.css";

// Served from our own site (next/font), so the brand fonts always load.
const heebo = Heebo({ subsets: ["hebrew", "latin"], variable: "--font-heebo", display: "swap" });
const frank = Frank_Ruhl_Libre({ subsets: ["hebrew", "latin"], variable: "--font-frank", display: "swap" });

export const metadata: Metadata = {
  title: "פרחים לכבוד שבת קודש – חנות פרחים",
  description:
    "זרים וסידורי פרחים לכבוד שבת קודש. הזמנה מראש, משלוח עד הבית, והנחת לקוח קבוע אוטומטית.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: {
    capable: true,
    title: "פרחים לשבת",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0e6b48",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="he" dir="rtl" className={`${heebo.variable} ${frank.variable}`} suppressHydrationWarning>
      <body className="min-h-screen bg-background font-sans">
        <VisitTracker />
        <PushPrompt />
        <StoreModeProvider>
          <SystemSettingsProvider>
            <AnnouncementBanner />
            <ToastProvider>{children}</ToastProvider>
          </SystemSettingsProvider>
        </StoreModeProvider>
      </body>
    </html>
  );
}