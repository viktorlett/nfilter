import { handler } from "@/lib/api";
import { providerStatus } from "@/lib/actions/registry";

export const GET = handler(async () => Response.json(providerStatus()));
