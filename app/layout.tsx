import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NEXUS-MCP | Autonomous Hotel Operations Console",
  description: "Model Context Protocol Operations Terminal & Live AI Tool Orchestration",
  icons: {
    icon: "/nexus-mcp-logo.jpg",
    apple: "/nexus-mcp-logo.jpg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
