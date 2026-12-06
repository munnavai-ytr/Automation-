import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Automation — Personal Multi-AI Agent Control Center',
  description:
    'Encrypted multi-provider API vault, silent failover orchestration, agent chat, and GitHub repository automation.',
  openGraph: {
    title: 'Automation — Personal Multi-AI Agent Control Center',
    description:
      'Encrypted multi-provider API vault, silent failover orchestration, agent chat, and GitHub repository automation.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Automation — Personal Multi-AI Agent Control Center',
    description:
      'Encrypted multi-provider API vault, silent failover orchestration, agent chat, and GitHub repository automation.',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0B0D14',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${jetbrainsMono.variable} dark`}
    >
      <body
        className="min-h-screen bg-[#0B0D14] text-slate-100 antialiased selection:bg-[#6C5CE7]/30 selection:text-white"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
