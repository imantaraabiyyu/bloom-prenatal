"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, NotebookText, MessageCircle, User, Briefcase } from "lucide-react";
import { MENU_ITEMS, menuKeyForPath, ROLE_LABEL } from "@/lib/family";

const ICONS = { dashboard: Home, journal: NotebookText, chat: MessageCircle, career: Briefcase, profile: User };

// The one topbar for every dashboard page (was copied by hand into each
// page). Shows only the member's own menu items (lib/family.js's
// resolveMenu, via lib/useMember.js) and marks the current one active. On
// phones the same .topbar-nav markup becomes the fixed bottom tab bar
// (app/globals.css).
export default function AppNav({ member, onLogout }) {
  const pathname = usePathname();
  const activeKey = menuKeyForPath(pathname);
  // Until the member has loaded, show the full nav so the layout doesn't jump.
  const items = member?.menu || MENU_ITEMS;
  const email = member?.user?.email || "";
  const displayName = member?.profile?.name || email;

  return (
    <div className="topbar">
      <div className="topbar-left">
        <div className="avatar">{(displayName || "?").charAt(0).toUpperCase()}</div>
        <span className="user-name">
          {displayName}
          {member?.role && <span className="user-role"> · {ROLE_LABEL[member.role]}</span>}
        </span>
      </div>
      <div className="topbar-nav">
        {items.map((item) => {
          const Icon = ICONS[item.key];
          return (
            <Link key={item.key} href={item.href} className={`nav-link ${activeKey === item.key ? "active" : ""}`}>
              <Icon size={19} /><span>{item.label}</span>
            </Link>
          );
        })}
      </div>
      <button className="btn-ghost" onClick={onLogout}>Keluar</button>
    </div>
  );
}
