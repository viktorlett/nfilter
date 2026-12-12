"use client";
import { useEffect, useState } from "react";
import { Avatar, Badge, Button, Card, ErrorText, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { toast } from "@/components/Toaster";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/client";

interface Member {
  userId: string;
  email: string;
  name: string;
  role: "owner" | "member";
}
interface Me {
  user: { id: string };
  workspace: { id: string; name: string; role: "owner" | "member" } | null;
}

export default function WorkspaceSettingsPage() {
  const { t } = useI18n();
  const [me, setMe] = useState<Me | null>(null);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "owner">("member");
  const [error, setError] = useState("");

  const [version, setVersion] = useState(0);
  const load = () => setVersion((v) => v + 1);

  useEffect(() => {
    Promise.all([api<Me>("/api/auth/me"), api<Member[]>("/api/workspaces/members")]).then(
      ([m, list]) => {
        setMe(m);
        setName(m.workspace?.name ?? "");
        setMembers(list);
      },
      (e) => setError(e.message),
    );
  }, [version]);

  async function run(fn: () => Promise<unknown>, done?: string) {
    setError("");
    try {
      await fn();
      if (done) toast(done, "success");
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!me || !members) return error ? <ErrorText>{error}</ErrorText> : <Spinner />;
  const isOwner = me.workspace?.role === "owner";

  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader title={t("settings.title")} subtitle={t("settings.subtitle")} />
      <ErrorText>{error}</ErrorText>

      <form
        className="flex flex-wrap gap-2 rounded-card bg-surface p-4 shadow-card"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api("/api/workspaces/current", { method: "PATCH", json: { name } }), t("settings.renamed"));
        }}
      >
        <Input className="min-w-48 flex-1" value={name} onChange={(e) => setName(e.target.value)} disabled={!isOwner} />
        {isOwner && <Button type="submit">{t("settings.rename")}</Button>}
      </form>

      <Card className="divide-y divide-line">
        {members.map((m) => (
          <div key={m.userId} className="flex flex-wrap items-center gap-3 px-5 py-3.5 text-sm">
            <Avatar name={m.name} seed={m.email} size={36} />
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{m.name}</div>
              <div className="text-ink-muted">{m.email}</div>
            </div>
            {isOwner && m.userId !== me.user.id ? (
              <Select
                value={m.role}
                onChange={(e) =>
                  run(() => api(`/api/workspaces/members/${m.userId}`, { method: "PATCH", json: { role: e.target.value } }), t("settings.roleChanged"))
                }
              >
                <option value="member">{t("roles.member")}</option>
                <option value="owner">{t("roles.owner")}</option>
              </Select>
            ) : (
              <Badge tone={m.role === "owner" ? "blue" : "neutral"}>{t(`roles.${m.role}`)}</Badge>
            )}
            {(isOwner || m.userId === me.user.id) && (
              <Button
                variant="ghost"
                onClick={() => {
                  const self = m.userId === me.user.id;
                  if (!window.confirm(self ? t("settings.confirmLeave") : t("settings.confirmRemove", { email: m.email }))) return;
                  run(async () => {
                    await api(`/api/workspaces/members/${m.userId}`, { method: "DELETE" });
                    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload is wanted: the session or workspace changed
                    if (self) window.location.assign("/");
                  }, self ? undefined : t("settings.removed"));
                }}
              >
                {m.userId === me.user.id ? t("settings.leave") : t("settings.remove")}
              </Button>
            )}
          </div>
        ))}
      </Card>

      {isOwner && (
        <form
          className="flex flex-wrap gap-2 rounded-card bg-surface p-4 shadow-card"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api("/api/workspaces/members", { method: "POST", json: { email, role } });
              setEmail("");
            }, t("settings.added"));
          }}
        >
          <Input type="email" className="min-w-56 flex-1" placeholder="colleague@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <Select value={role} onChange={(e) => setRole(e.target.value as "member" | "owner")}>
            <option value="member">{t("roles.member")}</option>
            <option value="owner">{t("roles.owner")}</option>
          </Select>
          <Button type="submit" variant="primary">
            {t("settings.add")}
          </Button>
        </form>
      )}
      {isOwner && <p className="text-xs text-ink-muted">{t("settings.help")}</p>}
    </div>
  );
}
