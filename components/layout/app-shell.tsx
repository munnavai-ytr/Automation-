'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Boxes,
  KeyRound,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Plug,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { PageTransition } from './page-transition';

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Keys & Models', href: '/keys-models', icon: KeyRound },
  { label: 'Agent Chat', href: '/agent-chat', icon: MessageSquare },
  { label: 'Connect', href: '/connect', icon: Plug },
  { label: 'Workspace', href: '/workspace', icon: LayoutGrid },
  { label: 'Settings', href: '/settings', icon: SlidersHorizontal },
];

export interface AppShellProps {
  userEmail: string;
  children: React.ReactNode;
}

export function AppShell({ userEmail, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  const activeNav =
    NAV_ITEMS.find(
      (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
    ) ?? NAV_ITEMS[0];

  const isAgentChat =
    pathname === '/agent-chat' || pathname.startsWith('/agent-chat/');

  React.useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyOverscroll = body.style.overscrollBehavior;

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';

    return () => {
      html.style.overflow = prevHtmlOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overflow = prevBodyOverflow;
      body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, []);

  React.useEffect(() => {
    if (!mobileOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut();
      if (error) {
        toast({
          title: 'Sign out failed',
          description: error.message,
          variant: 'error',
        });
        setSigningOut(false);
        return;
      }
      toast({
        title: 'Signed out',
        description: 'Your session has been closed.',
        variant: 'info',
      });
      router.push('/login');
      router.refresh();
    } catch (err) {
      toast({
        title: 'Sign out failed',
        description:
          err instanceof Error ? err.message : 'Unable to sign out right now.',
        variant: 'error',
      });
      setSigningOut(false);
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#0a0e17]/95 backdrop-blur-2xl border-r border-white/[0.07]">
      <div>
        <div className="flex h-16 items-center justify-between px-5 border-b border-white/[0.06]">
          <Link
            href="/keys-models"
            className="flex items-center gap-3 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 rounded-lg"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-400/25 bg-gradient-to-b from-indigo-500/25 to-indigo-600/10 text-indigo-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
              <Boxes className="h-4 w-4" />
            </div>
            <span className="font-display text-base font-semibold tracking-tight text-slate-100">
              AgentForge
            </span>
          </Link>

          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Primary navigation" className="px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium whitespace-nowrap shrink-0',
                  'transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)]',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70',
                  isActive
                    ? 'border border-white/[0.09] bg-white/[0.07] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                    : 'border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
                )}
              >
                <Icon
                  className={cn(
                    'h-4 w-4 shrink-0 transition-colors duration-150',
                    isActive
                      ? 'text-indigo-300'
                      : 'text-slate-500 group-hover:text-slate-300'
                  )}
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-white/[0.06]">
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3 space-y-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500">
              Signed in as
            </p>
            <p
              className="mt-0.5 truncate text-xs font-medium text-slate-200"
              title={userEmail}
            >
              {userEmail}
            </p>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="flex w-full h-9 items-center justify-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 text-xs font-medium text-slate-300 whitespace-nowrap shrink-0 transition-all duration-150 hover:bg-white/[0.07] hover:border-white/[0.14] hover:text-white disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 overflow-hidden flex flex-col bg-[#07090e] text-slate-100">
      {/* Soft ambient background gradient */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-48 left-1/4 h-[440px] w-[620px] rounded-full bg-indigo-600/[0.07] blur-[120px]" />
        <div className="absolute bottom-0 right-0 h-[360px] w-[480px] rounded-full bg-sky-500/[0.04] blur-[120px]" />
      </div>

      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[260px] lg:flex-col">
        {sidebarContent}
      </aside>

      {/* Mobile collapsible drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 bg-black/65 backdrop-blur-sm"
              aria-hidden="true"
            />
            <motion.aside
              initial={prefersReducedMotion ? { x: 0 } : { x: -272 }}
              animate={{ x: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { x: -272 }}
              transition={{
                duration: prefersReducedMotion ? 0 : 0.2,
                ease: [0.16, 1, 0.3, 1],
              }}
              className="fixed inset-y-0 left-0 z-50 w-[264px] max-w-[82vw] max-h-dvh overflow-y-auto overscroll-contain"
            >
              {sidebarContent}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main content column */}
      <div className="relative z-10 flex flex-1 min-h-0 flex-col overflow-hidden lg:pl-[260px]">
        <header className="shrink-0 z-20 flex h-14 lg:h-16 items-center justify-between gap-4 border-b border-white/[0.06] bg-[#07090e]/80 px-4 sm:px-8 backdrop-blur-xl">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              className="lg:hidden flex h-10 w-10 -ml-2 items-center justify-center rounded-lg text-slate-300 hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 whitespace-nowrap shrink-0">
                AgentForge
              </span>
              <span
                aria-hidden="true"
                className="hidden sm:inline text-slate-600"
              >
                /
              </span>
              <span className="font-medium text-slate-200 truncate">
                {activeNav.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-400 truncate max-w-[220px]">
              {userEmail}
            </span>
          </div>
        </header>

        {isAgentChat ? (
          <main className="flex-1 min-h-0 overflow-hidden flex flex-col">
            <PageTransition
              disableSlide
              className="flex-1 min-h-0 flex flex-col"
            >
              {children}
            </PageTransition>
          </main>
        ) : (
          <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            <div className="w-full max-w-5xl mx-auto px-4 sm:px-8 pt-8 pb-[max(2rem,env(safe-area-inset-bottom))]">
              <PageTransition>{children}</PageTransition>
            </div>
          </main>
        )}
      </div>
    </div>
  );
}
