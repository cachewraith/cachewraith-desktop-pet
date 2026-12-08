import { describe, expect, it } from 'vitest';

import { errorMessage } from './errors';

describe('errorMessage', () => {
  it('passes through Rust command rejections (strings)', () => {
    expect(errorMessage('That pet is still locked.', 'fallback')).toBe('That pet is still locked.');
  });

  it('uses Error messages', () => {
    expect(errorMessage(new Error('boom'), 'fallback')).toBe('boom');
  });

  it('falls back for empty or unknown values', () => {
    expect(errorMessage('  ', 'fallback')).toBe('fallback');
    expect(errorMessage({ code: 1 }, 'fallback')).toBe('fallback');
  });
});
