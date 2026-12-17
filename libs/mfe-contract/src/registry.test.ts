import { describe, expect, it } from 'vitest';
import { REMOTE_REGISTRY, isRegisteredRemote } from './registry';

describe('remote registry', () => {
  it('lists the agent remote, a React script remote that owns /ask', () => {
    expect(isRegisteredRemote('agent')).toBe(true);
    expect(REMOTE_REGISTRY.agent).toEqual({
      scope: 'bf_agent',
      type: 'script',
      framework: 'react',
      dist: 'dist/apps/remote-agent',
      page: '/ask',
    });
  });
});
