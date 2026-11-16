import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "AI Homework Study",
  description: "Submit and reflect on an AI conversation you used for homework.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="topbar">
          <div className="topbar-inner">
            <span className="brand">AI Homework Study</span>
            <span className="muted small">Prototype</span>
          </div>
        </div>
        {children}
      </body>
    </html>
  );
}
