/** Fired by the Ctrl+K palette after it opens a page, so the sidebar can return to its top. Sidebar clicks never fire it. */
export const PALETTE_NAVIGATED_EVENT = 'palette-navigated';

type Scrollable = { scrollTo?: (options: ScrollToOptions) => void; scrollTop?: number };
type MediaWindow = { matchMedia?: (query: string) => { matches: boolean } };

/** True when the user asked the system for reduced motion. */
export function prefersReducedMotion(win: MediaWindow | undefined = typeof window === 'undefined' ? undefined : window): boolean {
  return win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** Smooth scrolling, except for users who turned on reduced motion. */
export function scrollBehavior(reduced: boolean): ScrollBehavior {
  return reduced ? 'auto' : 'smooth';
}

/** Scroll an element (or the window) back to its top. */
export function scrollToTop(target: Scrollable | null | undefined, behavior: ScrollBehavior): void {
  if (!target) return;
  if (typeof target.scrollTo === 'function') target.scrollTo({ top: 0, behavior });
  else target.scrollTop = 0;
}
