import "./globals.css";
import type { Metadata } from "next";
import Sidebar from "@/components/Sidebar";

export const metadata: Metadata = {
  title: "Personal Finance Hub",
  description: "Multi-bank PDF parser → unified ledger → analytics.",
};

export default function RootLayout({
  children,
}: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen text-ink-900 dark:text-ink-50">
        <div className="flex min-h-screen">
          <Sidebar />
          <main className="flex-1 overflow-x-hidden">
            <div className="mx-auto max-w-[1400px] px-6 py-6">
              {children}
            </div>
          </main>
        </div>
      </body>
    </html>
  );
}
