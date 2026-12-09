"use client";
import { Logo } from "@/components/Logo";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button, ErrorText, Input, Label } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/client";

/** Only same-site paths, so ?next= can't send people to another site after login. */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

function LoginForm() {
  const params = useSearchParams();
  const { t } = useI18n();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "signup") await api("/api/auth/signup", { method: "POST", json: { email, name, password } });
      else await api("/api/auth/login", { method: "POST", json: { email, password } });
      // Full reload so the header picks up the new session.
      window.location.assign(safeNext(params.get("next")));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-[400px]">
      <div className="mb-6 flex justify-center">
        <Logo size="lg" />
      </div>
      <div className="rounded-card bg-surface p-7 shadow-pop sm:p-8">
        <h1 className="mb-1 text-2xl font-bold tracking-tight">{mode === "login" ? t("login.signInTitle") : t("login.signUpTitle")}</h1>
        <p className="mb-5 text-sm text-ink-muted">
          {mode === "login" ? t("login.newHere") : t("login.haveAccount")}{" "}
          <button
            type="button"
            className="font-semibold text-accent-strong hover:underline"
            onClick={() => {
              setMode(mode === "login" ? "signup" : "login");
              setError("");
            }}
          >
            {mode === "login" ? t("login.createAccount") : t("login.signIn")}
          </button>
        </p>
        <form onSubmit={submit} className="space-y-4">
          {mode === "signup" && (
            <div>
              <Label>{t("login.name")}</Label>
              <Input className="w-full" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            </div>
          )}
          <div>
            <Label>{t("login.email")}</Label>
            <Input className="w-full" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </div>
          <div>
            <Label hint={mode === "signup" ? t("login.passwordHint") : undefined}>{t("login.password")}</Label>
            <Input
              className="w-full"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              minLength={mode === "signup" ? 8 : undefined}
              required
            />
          </div>
          <ErrorText>{error}</ErrorText>
          <Button variant="primary" type="submit" disabled={busy} className="mt-2 w-full">
            {busy ? "…" : mode === "login" ? t("login.signIn") : t("login.signUp")}
          </Button>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
