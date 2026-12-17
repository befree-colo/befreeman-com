import { describe, expect, it, vi } from 'vitest';
import type { CareerContentBundle } from '@befreeman/content';
import { createContentLoader } from './content-loader';

const bundle = { version: 'c' } as unknown as CareerContentBundle;

describe('content loader', () => {
  it('fetches nothing until asked, then once for everyone', async () => {
    const fetchBundle = vi.fn(async () => bundle);
    const content = createContentLoader(fetchBundle);
    expect(fetchBundle).not.toHaveBeenCalled();
    expect(await Promise.all([content.load(), content.load()])).toEqual([bundle, bundle]);
    expect(await content.load()).toBe(bundle);
    expect(fetchBundle).toHaveBeenCalledOnce();
  });

  it('tries again after a failure', async () => {
    const fetchBundle = vi
      .fn<() => Promise<CareerContentBundle>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(bundle);
    const content = createContentLoader(fetchBundle);
    await expect(content.load()).rejects.toThrow('offline');
    expect(await content.load()).toBe(bundle);
    expect(fetchBundle).toHaveBeenCalledTimes(2);
  });
});
