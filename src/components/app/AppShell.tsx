"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FolderOpen, LayoutTemplate, Palette, Plus, Settings, TrendingUp, type LucideIcon } from "lucide-react";
import { useApi } from "@/components/common/api";
import { cn } from "@/lib/utils";

const NAV: { href: string; label: string; icon: LucideIcon; match: (p: string) => boolean }[] = [
  { href: "/new", label: "New Video", icon: Plus, match: (p) => p.startsWith("/new") },
  { href: "/projects", label: "Projects", icon: FolderOpen, match: (p) => p.startsWith("/projects") },
  { href: "/templates", label: "Templates", icon: LayoutTemplate, match: (p) => p.startsWith("/templates") },
  { href: "/trends", label: "Trend Radar", icon: TrendingUp, match: (p) => p.startsWith("/trends") },
  { href: "/styles", label: "Style Library", icon: Palette, match: (p) => p.startsWith("/styles") },
  { href: "/settings", label: "Settings", icon: Settings, match: (p) => p.startsWith("/settings") },
];

interface Health {
  ok: boolean;
  ffmpeg: string | null;
  anyKey: boolean;
  allKeys: boolean;
  worker: { alive: boolean; running: number };
}

function StatusDot({ tone }: { tone: "ok" | "warn" | "off" }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-1.5 rounded-full", tone === "ok" && "bg-success", tone === "warn" && "bg-warning", tone === "off" && "bg-muted-foreground/50")}
    />
  );
}

function SystemStatus() {
  const { data } = useApi<Health>("/api/health", { interval: 5000 });
  if (!data) return <div className="h-[74px]" />;
  const mode = data.allKeys ? "Live providers ready" : data.anyKey ? "Some keys missing" : "No keys · DEMO mode";
  return (
    <div className="space-y-1.5 px-3 pb-3 text-[11px] leading-tight text-muted-foreground" aria-label="System status">
      <div className="flex items-center gap-2">
        <StatusDot tone={data.worker.alive ? "ok" : "warn"} />
        <span>{data.worker.alive ? (data.worker.running ? `Worker · ${data.worker.running} running` : "Worker online") : "Worker offline"}</span>
      </div>
      {!data.worker.alive ? <div className="pl-3.5 font-mono text-[10px] text-warning">run: npm run dev</div> : null}
      <div className="flex items-center gap-2">
        <StatusDot tone={data.ffmpeg ? "ok" : "warn"} />
        <span>{data.ffmpeg ? `FFmpeg ${data.ffmpeg}` : "FFmpeg not found"}</span>
      </div>
      <div className="flex items-center gap-2">
        <StatusDot tone={data.allKeys ? "ok" : data.anyKey ? "warn" : "off"} />
        <span>{mode}</span>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  // The setup wizard is a focused, full-screen flow without the app chrome.
  if (pathname === "/setup" || pathname.startsWith("/setup/")) {
    return <main className="min-h-dvh overflow-auto">{children}</main>;
  }
  return (
    <div className="flex h-dvh flex-col md:flex-row">
      <aside className="hidden w-[15rem] shrink-0 flex-col border-r border-border bg-background md:flex lg:w-[16rem]" aria-label="Primary">
        <Link href="/projects" className="block px-5 pb-2 pt-6" aria-label="Kumquat home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/kumquat-logo-on-dark.svg" alt="Kumquat" className="h-11 w-auto" />
        </Link>
        <p className="px-5 pb-5 text-[12px] italic text-muted-foreground display">From words to editorial films.</p>
        <nav className="flex flex-1 flex-col gap-0.5 px-3">
          {NAV.map(({ href, label, icon: Icon, match }) => {
            const active = match(pathname);
            const primary = href === "/new";
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-colors",
                  primary && !active && "mb-2 border border-border bg-panel text-foreground hover:border-primary/60",
                  primary && active && "mb-2 border border-primary/60 bg-primary/10 text-lilac",
                  !primary && active && "bg-panel text-foreground",
                  !primary && !active && "text-muted-foreground hover:bg-panel/60 hover:text-foreground",
                )}
              >
                <Icon className={cn("size-4", active ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} strokeWidth={1.75} />
                {label}
              </Link>
            );
          })}
        </nav>
        <SystemStatus />
      </aside>

      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 md:hidden">
        <Link href="/projects" className="flex items-center" aria-label="Kumquat home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/kumquat-logo-on-dark.svg" alt="Kumquat" className="h-8 w-auto" />
        </Link>
        <nav className="flex items-center gap-1" aria-label="Primary">
          {NAV.map(({ href, label, icon: Icon, match }) => (
            <Link
              key={href}
              href={href}
              aria-label={label}
              aria-current={match(pathname) ? "page" : undefined}
              className={cn("rounded-lg p-2", match(pathname) ? "bg-panel text-primary" : "text-muted-foreground")}
            >
              <Icon className="size-4" />
            </Link>
          ))}
        </nav>
      </header>

      <main className="min-h-0 min-w-0 flex-1 overflow-auto">{children}</main>
    </div>
  );
}
