// Chain of Responsibility: each handler does one job with the shared context, then passes it to the next.
// A handler stops the chain by throwing (e.g. a guard refusing with a 409). Pure; no database access here.

export abstract class ChainHandler<C> {
  /** Shown in tests and logs, so the order of a chain can be checked. */
  abstract readonly name: string;
  private next: ChainHandler<C> | null = null;

  /** Links `handler` after this one and returns it, so links can be written a.setNext(b).setNext(c). */
  setNext<H extends ChainHandler<C>>(handler: H): H {
    this.next = handler;
    return handler;
  }

  /** Runs this handler's step, then the rest of the chain. */
  async handle(ctx: C): Promise<void> {
    await this.process(ctx);
    if (this.next) await this.next.handle(ctx);
  }

  /** The names of this handler and every one after it, in order. */
  names(): string[] {
    return [this.name, ...(this.next?.names() ?? [])];
  }

  protected abstract process(ctx: C): Promise<void>;
}

/** Links the handlers in the order given and returns the first one. */
export function linkChain<C>(handlers: ChainHandler<C>[]): ChainHandler<C> {
  if (!handlers.length) throw new Error("A chain needs at least one handler");
  handlers.reduce((prev, h) => prev.setNext(h));
  return handlers[0];
}
