import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Noto_Sans } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { Toaster } from "react-hot-toast";
import Navbar from "@/components/navbar";

const notoSansHeading = Noto_Sans({
  subsets: ["latin"],
  variable: "--font-heading",
});

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "NextRoleHQ | Your Career Search, Under Control",
    template: "%s | NextRoleHQ",
  },
  description:
    "NextRoleHQ is your personal career management workspace. Organize job applications, track interviews, manage follow-ups, and stay on top of your career opportunities.",
  applicationName: "NextRoleHQ",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={cn(
        "h-full",
        "antialiased",
        geistSans.variable,
        geistMono.variable,
        notoSansHeading.variable
      )}
    >
      <body className="min-h-full flex flex-col bg-white text-gray-900 overflow-x-hidden">
        <Toaster
          position="bottom-right"
          toastOptions={{ duration: 3500 }}
        />
        <Navbar />
        {children}
      </body>
    </html>
  );
}
