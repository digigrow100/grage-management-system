import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://garagebirmingham.co.uk"),
  title: "Garage Birmingham | My Garage CRM",
  description: "Manage customers, vehicles, bookings, jobs and invoices with Garage Birmingham.",
  applicationName: "Garage Birmingham",
  appleWebApp: { capable: true, title: "Garage Birmingham", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/api/app-icon/192", sizes: "192x192", type: "image/png" },
      { url: "/api/app-icon/512", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/api/app-icon/192", sizes: "192x192", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    url: "https://garagebirmingham.co.uk",
    siteName: "Garage Birmingham",
    title: "Garage Birmingham | My Garage CRM",
    description: "Manage customers, vehicles, bookings, jobs and invoices in one place.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Garage Birmingham | My Garage CRM",
    description: "Manage customers, vehicles, bookings, jobs and invoices in one place.",
  },
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
    },
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#071631",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex h-full min-h-screen bg-[var(--background)] text-[var(--foreground)]">
        {children}
      </body>
    </html>
  );
}
