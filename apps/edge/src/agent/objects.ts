import { DurableObject } from 'cloudflare:workers';

/** How long a session's question count is kept: the token's lifetime plus an hour. */
const SESSION_KEEP_MS = 3 * 60 * 60 * 1000;

/**
 * One per agent session (named by its `sid`): counts the session's questions and refuses past the limit. Its
 * storage is deleted once the session can no longer be used.
 */
export class AgentSession extends DurableObject {
  async take(max: number): Promise<{ ok: boolean; count: number }> {
    const count = (await this.ctx.storage.get<number>('count')) ?? 0;
    if (count >= max) return { ok: false, count };
    await this.ctx.storage.put('count', count + 1);
    if (count === 0) await this.ctx.storage.setAlarm(Date.now() + SESSION_KEEP_MS);
    return { ok: true, count: count + 1 };
  }

  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

export interface Reservation {
  ok: boolean;
  /** Set when `ok`: pass it to `settle`. */
  id?: string;
  /** Micro-dollars spent or reserved today, after this call. */
  spent: number;
}

/**
 * One per UTC date (named `YYYY-MM-DD`): the day's agent spend in micro-dollars. Each question reserves its
 * worst case first and goes ahead only if that fits under the ceiling, so concurrent questions can't push the
 * day over. Settling replaces the reservation with the actual cost; a reservation never settled (a stream that
 * failed before reporting usage) stays counted in full.
 */
export class AgentBudget extends DurableObject {
  async reserve(amount: number, ceiling: number): Promise<Reservation> {
    const spent = (await this.ctx.storage.get<number>('spent')) ?? 0;
    if (spent + amount > ceiling) return { ok: false, spent };
    const id = crypto.randomUUID();
    await this.ctx.storage.put({ spent: spent + amount, [`r:${id}`]: amount });
    return { ok: true, id, spent: spent + amount };
  }

  async settle(id: string, actual: number): Promise<number> {
    const reserved = await this.ctx.storage.get<number>(`r:${id}`);
    const spent = (await this.ctx.storage.get<number>('spent')) ?? 0;
    if (reserved === undefined) return spent;
    const next = Math.max(0, spent - reserved + actual);
    await this.ctx.storage.put('spent', next);
    await this.ctx.storage.delete(`r:${id}`);
    return next;
  }

  async spent(): Promise<number> {
    return (await this.ctx.storage.get<number>('spent')) ?? 0;
  }
}
