"use client";
import { APP_NAME, Logo } from "./Logo";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Avatar, IconButton, cx } from "./ui";
import {
  IconClose,
  IconDatabase,
  IconGlobe,
  IconGrid,
  IconLogout,
  IconMenu,
  IconPlus,
  IconSend, IconMail,
  IconSparkle,
  IconUpload,
  IconUsers,
} from "./icons";
import { LOCALES, type Locale } from "@/i18n/config";
import { saveLocale, useI18n } from "@/i18n/client";
import { api } from "@/lib/client";
import type { DatabaseSummary } from "@/lib/types";

type Role = "owner" | "member";
interface Me {
  user: { id: string; email: string; name: string };
  workspace: { id: string; name: string; role: Role } | null;
  workspaces: { id: string; name: string; role: Role }[];
}
interface Member {
  userId: string;
  email: string;
  name: string;
  role: Role;
}

const DATABASES_CHANGED = "nf:databases-changed";
/** Tells the sidebar to reload the database list (after a rename, for example). */
export function notifyDatabasesChanged() {
  window.dispatchEvent(new Event(DATABASES_CHANGED));
}

/**
 * The app frame: icon rail, sidebar (databases, members, a shortcut card) and top bar (language, workspace,
 * account). On small screens the sidebar becomes a drawer. The login page gets a bare canvas instead.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const bare = pathname === "/login";
  const [drawer, setDrawer] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [databases, setDatabases] = useState<DatabaseSummary[] | null>(null);
  const [members, setMembers] = useState<Member[] | null>(null);

  const loadDatabases = useCallback(() => {
    api<DatabaseSummary[]>("/api/databases").then(setDatabases, () => setDatabases(null));
  }, []);

  useEffect(() => {
    if (bare) return;
    api<Me>("/api/auth/me").then(setMe, () => setMe(null));
    loadDatabases();
  }, [bare, pathname, loadDatabases]);

  const workspaceId = me?.workspace?.id;
  useEffect(() => {
    if (!workspaceId) return;
    api<Member[]>("/api/workspaces/members").then(setMembers, () => setMembers(null));
  }, [workspaceId]);

  useEffect(() => {
    window.addEventListener(DATABASES_CHANGED, loadDatabases);
    return () => window.removeEventListener(DATABASES_CHANGED, loadDatabases);
  }, [loadDatabases]);

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  // Close the drawer whenever the page changes.
  const [drawerPath, setDrawerPath] = useState(pathname);
  if (drawerPath !== pathname) {
    setDrawerPath(pathname);
    setDrawer(false);
  }

  if (bare) {
    return (
      <div className="relative flex min-h-screen flex-col">
        <div className="absolute right-4 top-4">
          <LanguageSwitcher />
        </div>
        <main className="flex flex-1 items-start justify-center px-4 py-10 sm:items-center">{children}</main>
      </div>
    );
  }

  const sidebar = <Sidebar me={me} databases={databases} members={members} pathname={pathname} />;

  return (
    <div className="flex min-h-screen">
      <IconRail pathname={pathname} />
      <aside className="sticky top-0 hidden h-screen w-[264px] shrink-0 py-3 pr-1 lg:block">{sidebar}</aside>

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-ink/25 backdrop-blur-[2px]" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 w-[min(300px,85vw)] p-3">{sidebar}</div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar me={me} drawer={drawer} onToggleDrawer={() => setDrawer((d) => !d)} />
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 pb-10 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}

function IconRail({ pathname }: { pathname: string }) {
  const { t } = useI18n();
  const items = [
    { href: "/", label: t("nav.databases"), icon: IconGrid, active: pathname === "/" || pathname.startsWith("/databases") },
    { href: "/outbox", label: t("nav.outbox"), icon: IconSend, active: pathname.startsWith("/outbox") },
    { href: "/templates", label: t("nav.templates"), icon: IconMail, active: pathname.startsWith("/templates") },
    { href: "/settings", label: t("nav.members"), icon: IconUsers, active: pathname.startsWith("/settings") },
  ];
  return (
    <nav aria-label={APP_NAME} className="sticky top-0 hidden h-screen w-[72px] shrink-0 flex-col items-center gap-2 py-5 md:flex">
      <Link href="/" aria-label={APP_NAME} className="mb-4">
        <Logo wordmark={false} />
      </Link>
      {items.map(({ href, label, icon: Icon, active }) => (
        <Link
          key={href}
          href={href}
          aria-label={label}
          title={label}
          aria-current={active ? "page" : undefined}
          className={cx(
            "flex h-11 w-11 items-center justify-center rounded-2xl transition",
            active ? "bg-surface text-ink shadow-pill" : "text-ink-muted hover:bg-surface/70 hover:text-ink",
          )}
        >
          <Icon size={20} />
        </Link>
      ))}
      <Link
        href="/databases/new"
        aria-label={t("shell.newDatabase")}
        title={t("shell.newDatabase")}
        className="mt-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-ink text-white transition hover:bg-ink/85"
      >
        <IconPlus size={20} />
      </Link>
    </nav>
  );
}

function Sidebar({
  me,
  databases,
  members,
  pathname,
}: {
  me: Me | null;
  databases: DatabaseSummary[] | null;
  members: Member[] | null;
  pathname: string;
}) {
  const { t, nc } = useI18n();
  const activeId = /^\/databases\/([0-9a-f-]{36})/i.exec(pathname)?.[1]?.toLowerCase() ?? null;
  const active = databases?.find((d) => d.id === activeId) ?? null;

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-card bg-surface shadow-card">
      <div className="px-5 pb-3 pt-5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{t("nav.workspace")}</p>
        <p className="truncate text-base font-bold">{me?.workspace?.name ?? APP_NAME}</p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <SectionTitle
          action={
            <Link
              href="/databases/new"
              aria-label={t("shell.newDatabase")}
              title={t("shell.newDatabase")}
              className="flex h-6 w-6 items-center justify-center rounded-full text-ink-muted hover:bg-surface-muted hover:text-ink"
            >
              <IconPlus size={14} />
            </Link>
          }
        >
          {t("nav.databases")}
        </SectionTitle>
        <ul className="space-y-0.5">
          {databases?.map((d) => (
            <li key={d.id}>
              <Link
                href={`/databases/${d.id}`}
                aria-current={d.id === activeId ? "page" : undefined}
                className={cx(
                  "group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition",
                  d.id === activeId ? "bg-surface-muted font-semibold text-ink" : "text-ink-muted hover:bg-surface-muted/70 hover:text-ink",
                )}
              >
                <IconDatabase size={15} className="shrink-0 opacity-70" />
                <span className="min-w-0 flex-1 truncate">{d.name}</span>
                <span className="text-[11px] tabular-nums text-ink-faint">{nc(d.recordCount)}</span>
              </Link>
            </li>
          ))}
          {databases && databases.length === 0 && <li className="px-2.5 py-2 text-sm text-ink-faint">{t("shell.noDatabases")}</li>}
        </ul>

        <SectionTitle className="mt-5">{t("nav.outbox")}</SectionTitle>
        <Link
          href="/outbox"
          aria-current={pathname.startsWith("/outbox") ? "page" : undefined}
          className={cx(
            "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition",
            pathname.startsWith("/outbox") ? "bg-surface-muted font-semibold text-ink" : "text-ink-muted hover:bg-surface-muted/70 hover:text-ink",
          )}
        >
          <IconSend size={15} className="opacity-70" />
          {t("shell.sentMessages")}
        </Link>
        <Link
          href="/templates"
          aria-current={pathname.startsWith("/templates") ? "page" : undefined}
          className={cx(
            "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition",
            pathname.startsWith("/templates") ? "bg-surface-muted font-semibold text-ink" : "text-ink-muted hover:bg-surface-muted/70 hover:text-ink",
          )}
        >
          <IconMail size={15} className="opacity-70" />
          {t("nav.templates")}
        </Link>

        {members && members.length > 0 && (
          <>
            <SectionTitle
              className="mt-5"
              action={
                <Link href="/settings" className="text-[11px] font-semibold text-ink-muted hover:text-ink">
                  {t("shell.manage")}
                </Link>
              }
            >
              {t("nav.members")}
            </SectionTitle>
            <ul className="space-y-1">
              {members.slice(0, 6).map((m) => (
                <li key={m.userId} className="flex items-center gap-2.5 px-2.5 py-1">
                  <Avatar name={m.name} seed={m.email} size={28} />
                  <span className="min-w-0 flex-1 truncate text-sm">{m.name}</span>
                  {m.userId === me?.user.id ? (
                    <span className="text-[11px] text-ink-faint">{t("shell.you")}</span>
                  ) : m.role === "owner" ? (
                    <span className="text-[11px] text-ink-faint">{t("roles.owner")}</span>
                  ) : null}
                </li>
              ))}
              {members.length > 6 && (
                <li className="px-2.5 text-xs text-ink-faint">{t("shell.moreMembers", { count: members.length - 6 })}</li>
              )}
            </ul>
          </>
        )}
      </div>

      <ShortcutCard active={active} />
    </div>
  );
}

function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx("mb-1 flex items-center justify-between px-2.5", className)}>
      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{children}</h2>
      {action}
    </div>
  );
}

/** The gradient card at the bottom of the sidebar: a useful next step for where you are. */
function ShortcutCard({ active }: { active: DatabaseSummary | null }) {
  const { t } = useI18n();
  return (
    <div className="m-3 rounded-2xl bg-accent-gradient p-4 text-white shadow-accent">
      <IconSparkle size={20} className="mb-2 opacity-90" />
      {active ? (
        <>
          <p className="text-sm font-bold">{t("shell.importTitle")}</p>
          <p className="mt-1 text-xs leading-relaxed text-white/90">{t("shell.importBody", { name: active.name })}</p>
          <Link
            href={`/databases/${active.id}/import`}
            className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full bg-surface px-3.5 text-xs font-bold text-accent-strong transition hover:bg-surface/90"
          >
            <IconUpload size={14} />
            {t("database.importCsv")}
          </Link>
        </>
      ) : (
        <>
          <p className="text-sm font-bold">{t("shell.startTitle")}</p>
          <p className="mt-1 text-xs leading-relaxed text-white/90">{t("shell.startBody")}</p>
          <Link
            href="/databases/new"
            className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full bg-surface px-3.5 text-xs font-bold text-accent-strong transition hover:bg-surface/90"
          >
            <IconPlus size={14} />
            {t("shell.newDatabase")}
          </Link>
        </>
      )}
    </div>
  );
}

function TopBar({ me, drawer, onToggleDrawer }: { me: Me | null; drawer: boolean; onToggleDrawer: () => void }) {
  const { t } = useI18n();

  async function switchTo(value: string) {
    if (value === "new") {
      const name = window.prompt(t("nav.newWorkspacePrompt"));
      if (!name?.trim()) return;
      await api("/api/workspaces", { method: "POST", json: { name } });
    } else {
      await api("/api/auth/workspace", { method: "POST", json: { workspaceId: value } });
    }
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload is wanted: the session or workspace changed
    window.location.assign("/"); // full reload: ids on the current page belong to the old workspace
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload is wanted: the session or workspace changed
    window.location.assign("/login");
  }

  return (
    <header className="sticky top-0 z-30 bg-canvas/85 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-[1400px] items-center gap-2 px-4 sm:px-6 lg:px-8">
        <IconButton
          label={drawer ? t("shell.closeMenu") : t("shell.openMenu")}
          aria-expanded={drawer}
          onClick={onToggleDrawer}
          className="bg-surface shadow-pill lg:hidden"
        >
          {drawer ? <IconClose /> : <IconMenu />}
        </IconButton>
        <Link href="/" aria-label={APP_NAME} className="md:hidden">
          <Logo size="sm" wordmark={false} className="sm:hidden" />
          <Logo size="sm" className="hidden sm:inline-flex" />
        </Link>

        <div className="ml-auto flex items-center gap-2">
          <LanguageSwitcher />
          {me && (
            <select
              aria-label={t("nav.workspace")}
              className="hidden h-9 max-w-44 rounded-full bg-surface px-3 text-sm font-semibold shadow-pill ring-1 ring-line sm:block"
              value={me.workspace?.id ?? ""}
              onChange={(e) => switchTo(e.target.value)}
            >
              {!me.workspace && <option value="">{t("nav.noWorkspace")}</option>}
              {me.workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
              <option value="new">{t("nav.newWorkspace")}</option>
            </select>
          )}
          {me && (
            <div className="flex items-center gap-1 rounded-full bg-surface py-1 pl-1 pr-1 shadow-pill ring-1 ring-line">
              <Avatar name={me.user.name} seed={me.user.email} size={28} />
              <span className="hidden max-w-32 truncate px-1.5 text-sm font-semibold sm:inline" title={me.user.email}>
                {me.user.name}
              </span>
              <IconButton label={t("nav.logout")} onClick={logout} className="h-7 w-7">
                <IconLogout size={15} />
              </IconButton>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

function LanguageSwitcher() {
  const { t, locale } = useI18n();
  const router = useRouter();
  return (
    <label className="flex h-9 items-center gap-1.5 rounded-full bg-surface pl-3 pr-1 text-sm shadow-pill ring-1 ring-line">
      <IconGlobe size={15} className="text-ink-muted" />
      <select
        aria-label={t("nav.language")}
        className="h-full bg-transparent pr-2 font-semibold focus:outline-none"
        value={locale}
        onChange={(e) => {
          saveLocale(e.target.value as Locale);
          router.refresh(); // the server re-reads the cookie and re-renders in the new language
        }}
      >
        {LOCALES.map((l) => (
          <option key={l} value={l}>
            {t(`languages.${l}`)}
          </option>
        ))}
      </select>
    </label>
  );
}
