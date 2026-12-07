import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "OpenSea Mint Eligibility Checker",
  description:
    "Paste an OpenSea mint link and your wallet address to check which phase you are eligible for. Checker only, never asks for your private key.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
