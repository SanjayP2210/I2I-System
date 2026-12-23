import { describe, expect, it } from 'vitest';
import { prefersReducedMotion, scrollBehavior, scrollToTop } from './scroll';

describe('scroll reset after navigation', () => {
  it('scrolls smoothly, but not when the user turned on reduced motion', () => {
    expect(scrollBehavior(false)).toBe('smooth');
    expect(scrollBehavior(true)).toBe('auto');
    expect(prefersReducedMotion({ matchMedia: () => ({ matches: true }) })).toBe(true);
    expect(prefersReducedMotion({ matchMedia: () => ({ matches: false }) })).toBe(false);
    expect(prefersReducedMotion({})).toBe(false);
  });

  it('returns an element to its top, with scrollTo or with scrollTop', () => {
    const calls: ScrollToOptions[] = [];
    scrollToTop({ scrollTo: (o) => calls.push(o) }, 'auto');
    expect(calls).toEqual([{ top: 0, behavior: 'auto' }]);
    const plain = { scrollTop: 480 };
    scrollToTop(plain, 'smooth');
    expect(plain.scrollTop).toBe(0);
    expect(() => scrollToTop(null, 'auto')).not.toThrow();
  });
});
