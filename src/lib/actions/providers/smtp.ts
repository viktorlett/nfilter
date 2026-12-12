import nodemailer, { type Transporter } from "nodemailer";
import type SMTPPool from "nodemailer/lib/smtp-pool";
import { htmlToText, isHtml, toEmailHtml } from "../../rich-text";
import type { MessageProvider, OutgoingMessage } from "./types";

/**
 * Sends email through any SMTP server (Gmail/Google Workspace, Microsoft 365, Amazon SES SMTP, Mailgun,
 * Postmark, a company relay, ...). Select it with EMAIL_PROVIDER=smtp and set:
 *   SMTP_HOST, SMTP_PORT (587), SMTP_SECURE (true for port 465), SMTP_USER, SMTP_PASS,
 *   SMTP_FROM ("Acme <news@acme.com>"), SMTP_REPLY_TO (optional).
 */
export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string | null;
  pass: string | null;
  from: string;
  replyTo: string | null;
};

const env = (name: string) => process.env[name]?.trim() || null;

/** Reads the SMTP settings from the environment; `error` says what is missing or wrong. */
export function smtpConfig(): { config: SmtpConfig; error: null } | { config: null; error: string } {
  const host = env("SMTP_HOST");
  const from = env("SMTP_FROM");
  const missing = [!host && "SMTP_HOST", !from && "SMTP_FROM"].filter(Boolean);
  if (missing.length) return { config: null, error: `set ${missing.join(" and ")}` };
  const port = Number(env("SMTP_PORT") ?? 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { config: null, error: "SMTP_PORT must be a port number" };
  const user = env("SMTP_USER");
  const pass = env("SMTP_PASS");
  if (!!user !== !!pass) return { config: null, error: "set both SMTP_USER and SMTP_PASS, or neither" };
  const secureEnv = env("SMTP_SECURE")?.toLowerCase();
  const secure = secureEnv ? secureEnv === "true" || secureEnv === "1" : port === 465;
  return { config: { host: host!, port, secure, user, pass, from: from!, replyTo: env("SMTP_REPLY_TO") }, error: null };
}

/** The email for one message: an HTML part and a plain-text part from the same body. */
export function buildMail(message: OutgoingMessage, config: Pick<SmtpConfig, "from" | "replyTo">) {
  const html = toEmailHtml(message.html ?? message.body);
  const text = isHtml(message.body) ? htmlToText(message.body) : message.body;
  return {
    from: config.from,
    ...(config.replyTo ? { replyTo: config.replyTo } : {}),
    to: message.to,
    subject: message.subject ?? "",
    text,
    html,
  };
}

type MakeTransport = (options: SMTPPool.Options) => Pick<Transporter<SMTPPool.SentMessageInfo>, "sendMail" | "close">;

/** An SMTP provider; tests pass their own transport factory. */
export function createSmtpProvider(makeTransport: MakeTransport = (o) => nodemailer.createTransport(o)): MessageProvider {
  // One pooled connection set, rebuilt only when the settings change.
  let cached: { key: string; transport: ReturnType<MakeTransport> } | null = null;
  const transportFor = (config: SmtpConfig) => {
    const key = JSON.stringify([config.host, config.port, config.secure, config.user, config.pass]);
    if (cached?.key !== key) {
      cached?.transport.close();
      cached = {
        key,
        transport: makeTransport({
          host: config.host,
          port: config.port,
          secure: config.secure,
          ...(config.user ? { auth: { user: config.user, pass: config.pass! } } : {}),
          pool: true,
          maxConnections: 3,
        }),
      };
    }
    return cached.transport;
  };

  return {
    name: "smtp",
    channels: ["email"],
    configError: () => smtpConfig().error,
    async send(message) {
      const { config, error } = smtpConfig();
      if (!config) return { ok: false, error: `SMTP is not configured: ${error}` };
      if (message.channel !== "email") return { ok: false, error: `SMTP can't send ${message.channel}` };
      try {
        const info = await transportFor(config).sendMail(buildMail(message, config));
        if (info.rejected?.length) return { ok: false, error: `Rejected by the mail server: ${info.response ?? "no reason given"}` };
        return { ok: true, providerMessageId: info.messageId };
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
  };
}

export const smtpProvider = createSmtpProvider();
