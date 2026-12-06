'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard,
  KeyRound,
  MessageSquare,
  GitBranch,
  Settings,
  Menu,
  X,
  LogOut,
  Cpu,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

interface AppShellProps {
  userEmail: string;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/chat', label: 'Agent Chat', icon: MessageSquare },
  { href: '/vault', label: 'API Key Vault', icon: KeyRound },
  { href: '/github', label: 'GitHub Agent', icon: GitBranch },
  { href: '/settings', label: 'Settings', icon: Settings },
] as const;

export default function AppShell({ userEmail, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const activeNav = NAV_ITEMS.find((item) => pathname.startsWith(item.href)) ?? NAV_ITEMS[0];

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push('/login');
      router.refresh();
    } catch {
      setSigningOut(false);
    }
  }

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#0B0D14] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col md:border-r md:border-white/[0.08] md:bg-[#121521]">
        <div className="flex h-16 items-center gap-2.5 border-b border-white/[0.08] px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#6C5CE7]/20 text-[#9D91F8]">
            <Cpu className="h-4 w-4" />
          </div>
          <span className="text-base font-semibold tracking-tight text-white whitespace-nowrap">
            Automation
          </span>
        </div>

        <nav aria-label="Primary Navigation" className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#6C5CE7]/15 text-white border border-[#6C5CE7]/30'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200 border border-transparent'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-[#9D91F8]' : 'text-slate-400'
                  }`}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/[0.08] p-4 space-y-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-slate-400">{userEmail}</p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#0B0D14] px-3.5 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/[0.05] hover:text-white disabled:opacity-50"
          >
            <LogOut className="h-4 w-4 shrink-0 text-slate-400" />
            <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Mobile Top Bar (56px height, < 15% mobile viewport) */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-white/[0.08] bg-[#121521]/95 px-3 backdrop-blur-md md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-200 hover:bg-white/[0.06]"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="truncate px-2 text-sm font-semibold text-white">
            {activeNav.label}
          </span>
          <Link
            href="/settings"
            aria-label="Settings"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 hover:bg-white/[0.06] hover:text-white"
          >
            <Settings className="h-5 w-5" />
          </Link>
        </header>

        {/* Mobile Drawer Navigation */}
        <AnimatePresence>
          {mobileOpen && (
            <div className="fixed inset-0 z-50 md:hidden">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setMobileOpen(false)}
                className="fixed inset-0 bg-black/70 backdrop-blur-sm"
              />
              <motion.aside
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-white/[0.08] bg-[#121521] shadow-2xl"
              >
                <div className="flex h-14 items-center justify-between border-b border-white/[0.08] px-4">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#6C5CE7]/20 text-[#9D91F8]">
                      <Cpu className="h-4 w-4" />
                    </div>
                    <span className="text-base font-semibold text-white">Automation</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileOpen(false)}
                    aria-label="Close navigation menu"
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 hover:bg-white/[0.06] hover:text-white"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <nav aria-label="Mobile Navigation" className="flex-1 space-y-1 p-3 overflow-y-auto">
                  {NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const isActive = pathname.startsWith(item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMobileOpen(false)}
                        className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                          isActive
                            ? 'bg-[#6C5CE7]/15 text-white border border-[#6C5CE7]/30'
                            : 'text-slate-300 hover:bg-white/[0.04] border border-transparent'
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isActive ? 'text-[#9D91F8]' : 'text-slate-400'
                          }`}
                        />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </nav>

                <div className="border-t border-white/[0.08] p-4 space-y-3">
                  <p className="truncate text-xs text-slate-400">{userEmail}</p>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={signingOut}
                    className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#0B0D14] px-3.5 py-2 text-sm font-medium text-slate-300 hover:bg-white/[0.05] hover:text-white"
                  >
                    <LogOut className="h-4 w-4 shrink-0 text-slate-400" />
                    <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
                  </button>
                </div>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        {/* Page Viewport */}
        <main className="flex-1 min-w-0">{children}</main>
      </div>
    </div>
  );
}
