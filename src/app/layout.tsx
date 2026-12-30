import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { AmplifyProvider } from "@/components/AmplifyProvider";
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
    "Track return deadlines, store unfaded receipts in AWS Amplify, get SES reminders before windows close, and draft one-click return or warranty claim letters.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={plusJakartaSans.variable}>
      <body className="min-h-screen antialiased">
        <AmplifyProvider>{children}</AmplifyProvider>
      </body>
    </html>
  );
}
