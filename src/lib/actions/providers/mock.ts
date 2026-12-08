import type { MessageProvider } from "./types";

let counter = 0;

/**
 * Sends nothing. Logs each message to the server console and reports success, so the full
 * flow (filter -> view -> action -> outbox) can be used before real providers are configured.
 */
export const mockProvider: MessageProvider = {
  name: "mock",
  channels: ["email", "sms", "whatsapp"],
  async send(message) {
    counter += 1;
    const id = `mock_${Date.now().toString(36)}_${counter}`;
    if (process.env.MOCK_PROVIDER_LOG !== "off") {
      console.log(
        `[mock ${message.channel}] to=${message.to}` +
          (message.subject ? ` subject=${JSON.stringify(message.subject)}` : "") +
          ` body=${JSON.stringify(message.body.slice(0, 200))}`,
      );
    }
    return { ok: true, providerMessageId: id };
  },
};
