import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "QueryForge · Database workspace",
  description: "A self-hosted PostgreSQL development workspace",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
