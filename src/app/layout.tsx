import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import "./saas.css";

export const metadata: Metadata = {
  title: {
    default: "PromptForge — Plan the build before you prompt",
    template: "%s · PromptForge"
  },
  description: "Turn software ideas, READMEs, and project specs into a reviewed technical blueprint, ordered coding prompts, and a build plan you can track. PromptForge plans your AI-assisted development workflow; you stay in control of execution.",
  applicationName: "PromptForge"
};

export const viewport: Viewport = {
  themeColor: "#171521",
  colorScheme: "dark light"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
