import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Campus Pulse — demand intelligence for campus food",
  description: "Every craving is a signal. Every signal is an opportunity. A Swiggy Food for Thought 2.0 prototype.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
