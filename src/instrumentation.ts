export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NFILTER_WORKER !== "off") {
    const { startWorker } = await import("./lib/worker");
    startWorker();
  }
}
