import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'TETRAX — Tournament Tetris Studio',
  description:
    'Deterministic 60Hz Guideline Tetris platform with zero-lag Canvas rendering, AI Bot battles, and real-time 1v1 multiplayer.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-obsidian-backdrop font-sans text-obsidian-text antialiased selection:bg-cyan-500/30">
        {children}
      </body>
    </html>
  );
}
