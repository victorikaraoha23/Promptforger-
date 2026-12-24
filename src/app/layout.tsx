import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "PromptForge — Build with a plan",
    template: "%s · PromptForge"
  },
  description: "Turn software ideas into clear architecture, ordered development tasks, and coding prompts your AI tools can execute one step at a time.",
  applicationName: "PromptForge"
};

export const viewport: Viewport = {
  themeColor: "#171521",
  colorScheme: "dark light"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
