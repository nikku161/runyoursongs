import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import { appUrl } from "@/lib/env";
import "./globals.css";

const archivo = Archivo({
  subsets: ["latin"],
  weight: ["400", "700", "900"],
  variable: "--font-archivo",
  display: "swap",
});

const DESCRIPTION =
  "Cadence-matched, mood-checked, sequenced like a real run — built from your own library, your own runs, your own taste. Connect Spotify and Strava.";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: "runyoursongs — run to your own songs",
  description: DESCRIPTION,
  applicationName: "runyoursongs",
  openGraph: {
    title: "runyoursongs — run to your own songs",
    description: DESCRIPTION,
    siteName: "runyoursongs",
    type: "website",
    url: "/",
  },
  twitter: { card: "summary_large_image", title: "runyoursongs", description: DESCRIPTION },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={archivo.variable}>
      <body>{children}</body>
    </html>
  );
}
