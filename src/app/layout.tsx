import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { AmplifyProvider } from "@/components/AmplifyProvider";
import { ServiceWorkerRegistration } from "@/components/ServiceWorkerRegistration";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ReturnVault | Return window and warranty tracker",
  description:
    "Snap a receipt or paste an order email. ReturnVault tracks return and warranty deadlines, reminds you in time, and writes the return or warranty letter.",
  applicationName: "ReturnVault",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "ReturnVault",
    statusBarStyle: "default",
  },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0F766E",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={plusJakartaSans.variable}>
      <head>
        <meta name="apple-mobile-web-app-capable" content="yes" />
      </head>
      <body className="min-h-screen antialiased">
        <AmplifyProvider>{children}</AmplifyProvider>
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
