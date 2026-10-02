import { describe, expect, it } from 'vitest';
import { hashForWorkspace, workspaceFromHash } from './workspace.js';

describe('workspace hash', () => {
  it('round-trips Live, Exceptions, and Admin without a mutation query', () => {
    expect(workspaceFromHash(hashForWorkspace('exceptions'))).toBe('exceptions');
    expect(workspaceFromHash(hashForWorkspace('admin'))).toBe('admin');
    expect(workspaceFromHash(hashForWorkspace('live'))).toBe('live');
    expect(workspaceFromHash('')).toBe('live');
    expect(hashForWorkspace('exceptions')).not.toMatch(/resolve|memberships/);
  });
});
