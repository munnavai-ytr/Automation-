import type { Metadata, Viewport } from 'next';
import { ToastProvider } from '@/components/ui/toast';
import './globals.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
};

export const metadata: Metadata = {
  title: 'AgentForge',
  description:
    'Personal AI agent workspace for managing model keys, agent chats, integrations, and execution settings.',
  openGraph: {
    title: 'AgentForge',
    description:
      'Personal AI agent workspace for managing model keys, agent chats, integrations, and execution settings.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AgentForge',
    description:
      'Personal AI agent workspace for managing model keys, agent chats, integrations, and execution settings.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[#07090e] text-slate-100 antialiased selection:bg-indigo-500/30 selection:text-indigo-100"
      >
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
