"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import type { SessionInfo } from "@/lib/types";
import { Icon } from "./icons";

export type ShellSection = "daily-log" | "roster";

interface NavItem {
  label: string;
  /** Route in this app; null when the screen is still Flutter-only. */
  href: string | null;
  section?: ShellSection;
}

// The Daily Log and roster control (WO-343) are migrated. Settings is shown
// disabled, with the reason, so the navigation reads like the approved design
// without offering a screen that does not exist here.
const NAV: NavItem[] = [
  { label: "Daily Log", href: "/podcasts/daily-log", section: "daily-log" },
  { label: "Podcasts", href: "/podcasts/roster", section: "roster" },
  { label: "Add Podcast", href: "/podcasts/roster?add=1" },
  { label: "Settings", href: null },
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function UserMenu({ session }: { session: SessionInfo }) {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const profile = session.profile;
  const name = profile?.displayName || (session.authActive ? "Signed in" : "API auth disabled");

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function signOut() {
    setSigningOut(true);
    try {
      await fetch("/api/session", { method: "DELETE" });
    } finally {
      window.location.assign("/login");
    }
  }

  return (
    <div className="sw-user" ref={ref}>
      <button type="button" className="sw-avatar" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label={`Account: ${name}`} title={name}>
        {session.authActive && profile?.displayName ? initials(profile.displayName) : <Icon name="person" size={18} />}
      </button>
      {open && (
        <div className="sw-user-menu" role="menu">
          <div className="sw-user-name">{name}</div>
          {profile?.role && <div className="sw-user-role">{profile.role}</div>}
          {session.authActive && (
            <button type="button" role="menuitem" className="sw-user-logout" onClick={signOut} disabled={signingOut}>
              <Icon name="logout" size={16} /> {signingOut ? "Signing out..." : "Sign out"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Top navigation shell. [toolbar] holds the current screen's search, date and refresh controls. */
export function Shell({
  session,
  section = "daily-log",
  toolbar,
  children,
}: {
  session: SessionInfo;
  section?: ShellSection;
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="sw-shell">
      <header className="sw-nav">
        <a className="sw-brand" href="/podcasts/daily-log" aria-label="StreamWatch Daily Log">
          <img src="/tmz_red.png" alt="TMZ" width={50} height={28} />
          <span className="sw-brand-name">StreamWatch</span>
        </a>
        <nav className="sw-nav-links" aria-label="StreamWatch">
          {NAV.map((item) => {
            const active = item.section === section;
            return item.href ? (
              <a key={item.label} className={`sw-nav-link${active ? " sw-nav-link--active" : ""}`} href={item.href} aria-current={active ? "page" : undefined}>
                {item.label}
              </a>
            ) : (
              <span key={item.label} className="sw-nav-link sw-nav-link--disabled" aria-disabled="true" title="Not migrated yet. Use the Flutter app.">
                {item.label}
              </span>
            );
          })}
        </nav>
        <div className="sw-nav-tools">
          {toolbar}
          <UserMenu session={session} />
        </div>
      </header>
      <main className="sw-content">{children}</main>
    </div>
  );
}
