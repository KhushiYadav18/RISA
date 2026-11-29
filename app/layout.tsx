import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import { IBM_Plex_Sans } from "next/font/google";
import Copilot from "@/components/Copilot";

const plex = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-body", display: "swap" });

export const metadata: Metadata = { title: "CampusFest Growth Center", description: "Attendee growth performance desk, Delhi NCR edition" };

const NAV = [["/", "Overview"], ["/campaigns", "Campaigns"], ["/diagnose", "Diagnose"], ["/decisions", "Decisions"], ["/execute", "Execute"]];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={plex.variable} style={{ ["--font-display" as any]: "var(--font-body)" }}>
      <body>
        <header className="bg-ink text-white">
          <div className="mx-auto max-w-6xl px-4 py-3 flex flex-wrap items-center gap-x-8 gap-y-2">
            <div className="font-display text-lg font-semibold">CampusFest Growth Center <span className="text-marigold">(Delhi NCR)</span></div>
            <nav className="flex gap-5 text-sm">
              {NAV.map(([href, label]) => (<Link key={href} href={href} className="hover:text-marigold">{label}</Link>))}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
        <Copilot />
      </body>
    </html>
  );
}
