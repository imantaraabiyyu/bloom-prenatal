import "./globals.css";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";

export const metadata = {
  title: "Bloom — Tumbuh Bersama Keluarga",
  description: "Pelacak gizi untuk seluruh keluarga (termasuk mode kehamilan & menyusui), jurnal, dan Career radar.",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Bloom" },
};

export const viewport = {
  themeColor: "#251722",
  // Without this, env(safe-area-inset-*) in globals.css never activates --
  // it's what lets the page draw under (and then pad around) the status
  // bar/notch/gesture-nav area once installed as a standalone PWA. A no-op
  // in a normal browser tab (Chrome/Safari already reserve that space
  // themselves there).
  viewportFit: "cover",
};

export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <head>
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
      </head>
      <body>
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
