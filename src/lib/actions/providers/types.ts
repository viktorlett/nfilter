import type { Channel } from "../../types";

export interface OutgoingMessage {
  channel: Channel;
  to: string;
  subject?: string; // email only
  /** Plain text; for a rich-text email, the text version of `html`. */
  body: string;
  /** Email only: the HTML body, already filled and sanitized. */
  html?: string;
}

export type SendResult = { ok: true; providerMessageId?: string } | { ok: false; error: string };

/**
 * A messaging provider. To add a real one (SMTP, SendGrid, Twilio, WhatsApp Cloud API, ...):
 * 1. implement this interface in a new file in this folder,
 * 2. register it in ../registry.ts,
 * 3. set EMAIL_PROVIDER / SMS_PROVIDER / WHATSAPP_PROVIDER to its name in .env.local.
 */
export interface MessageProvider {
  name: string;
  channels: Channel[];
  /** Returns a reason when required configuration (API keys etc.) is missing. */
  configError?(): string | null;
  send(message: OutgoingMessage): Promise<SendResult>;
}
