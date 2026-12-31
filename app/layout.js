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
  // Required for env(safe-area-inset-*) in globals.css to apply in the installed PWA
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
