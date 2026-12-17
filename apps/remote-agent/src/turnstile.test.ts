import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runHumanCheck } from './turnstile';

type Callbacks = Record<string, ((token?: string) => void) | undefined>;

let widget: Callbacks;
const remove = vi.fn();

beforeEach(() => {
  remove.mockClear();
  window.turnstile = {
    render: (_container, options) => {
      widget = options as unknown as Callbacks;
      return 'widget-1';
    },
    remove,
  };
});
afterEach(() => {
  delete window.turnstile;
  vi.useRealTimers();
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('runHumanCheck', () => {
  it('resolves with the token and removes the widget', async () => {
    const check = runHumanCheck(document.createElement('div'), 'k');
    await flush();
    widget['callback']?.('token');
    await expect(check).resolves.toBe('token');
    await flush();
    expect(remove).toHaveBeenCalledWith('widget-1');
  });

  it.each(['error-callback', 'expired-callback', 'timeout-callback', 'unsupported-callback'])(
    'rejects on %s and removes the widget',
    async (name) => {
      const check = runHumanCheck(document.createElement('div'), 'k');
      await flush();
      widget[name]?.();
      await expect(check).rejects.toThrow(/human check/);
      await flush();
      expect(remove).toHaveBeenCalledWith('widget-1');
    },
  );

  it('rejects at the deadline when nothing answers', async () => {
    vi.useFakeTimers();
    const check = runHumanCheck(document.createElement('div'), 'k', 1000);
    const outcome = expect(check).rejects.toThrow('human check timed out');
    await vi.advanceTimersByTimeAsync(1000);
    await outcome;
  });

  it('settles once: a late callback after the deadline changes nothing', async () => {
    vi.useFakeTimers();
    const check = runHumanCheck(document.createElement('div'), 'k', 1000);
    const outcome = expect(check).rejects.toThrow('human check timed out');
    await vi.advanceTimersByTimeAsync(1000);
    widget['callback']?.('late');
    await outcome;
  });
});
