import "server-only";
import type { Channel } from "../types";
import { mockProvider } from "./providers/mock";
import { smtpProvider } from "./providers/smtp";
import type { MessageProvider } from "./providers/types";

/** All available providers by name. Add real providers here. */
const PROVIDERS: Record<string, MessageProvider> = {
  [mockProvider.name]: mockProvider,
  [smtpProvider.name]: smtpProvider,
};

const ENV_VAR: Record<Channel, string> = {
  email: "EMAIL_PROVIDER",
  sms: "SMS_PROVIDER",
  whatsapp: "WHATSAPP_PROVIDER",
};

export function providerNameFor(channel: Channel): string {
  return process.env[ENV_VAR[channel]]?.trim() || "mock";
}

export function getProvider(channel: Channel): MessageProvider {
  const name = providerNameFor(channel);
  const provider = PROVIDERS[name];
  if (!provider) throw new Error(`${ENV_VAR[channel]}="${name}" is not a registered provider`);
  if (!provider.channels.includes(channel)) throw new Error(`Provider "${name}" can't send ${channel}`);
  const err = provider.configError?.();
  if (err) throw new Error(`Provider "${name}" is not configured: ${err}`);
  return provider;
}

export function providerStatus(): Record<Channel, { provider: string; ready: boolean; error: string | null }> {
  const out = {} as Record<Channel, { provider: string; ready: boolean; error: string | null }>;
  for (const channel of Object.keys(ENV_VAR) as Channel[]) {
    try {
      out[channel] = { provider: getProvider(channel).name, ready: true, error: null };
    } catch (e) {
      out[channel] = { provider: providerNameFor(channel), ready: false, error: (e as Error).message };
    }
  }
  return out;
}
