"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  KeyRound,
  MessagesSquare,
  Github,
  Settings,
  LogOut,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/keys", label: "API Keys", icon: KeyRound },
  { href: "/chat", label: "Agent Chat", icon: MessagesSquare },
  { href: "/github", label: "GitHub", icon: Github },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Sidebar({ email }: { email: string }) {
  const pathname = usePathname();
  const router = useRouter();

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <aside className="w-64 shrink-0 h-screen sticky top-0 border-r border-border-subtle bg-bg-raised/60 backdrop-blur-xl flex flex-col">
      <div className="px-5 py-5 flex items-center gap-2.5">
        <div className="h-8 w-8 rounded-xl bg-accent/15 border border-accent/20 flex items-center justify-center text-base">
          ⚡
        </div>
        <span className="font-semibold text-text-primary tracking-tight">
          Automation
        </span>
      </div>

      <nav className="flex-1 px-3 space-y-0.5 mt-2">
        {NAV_ITEMS.map((item) => {
          const isActive =
            pathname === item.href || pathname.startsWith(item.href + "/");
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all duration-150 relative",
                isActive
                  ? "bg-accent/10 text-text-primary"
                  : "text-text-secondary hover:bg-bg-overlay hover:text-text-primary"
              )}
            >
              {isActive && (
                <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-full bg-accent" />
              )}
              <Icon
                size={17}
                strokeWidth={2}
                className={cn(
                  isActive ? "text-accent" : "text-text-muted group-hover:text-text-secondary"
                )}
              />
              <span className="font-medium">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-border-subtle">
        <div className="flex items-center gap-2.5 px-2 py-2 rounded-xl hover:bg-bg-overlay transition-colors group">
          <div className="h-8 w-8 rounded-full bg-gradient-to-br from-accent to-accent-hover flex items-center justify-center text-xs font-semibold text-white shrink-0">
            {email.charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs text-text-primary truncate">{email}</p>
          </div>
          <button
            onClick={handleLogout}
            title="Log out"
            className="opacity-0 group-hover:opacity-100 transition-opacity text-text-muted hover:text-danger p-1"
          >
            <LogOut size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
}
