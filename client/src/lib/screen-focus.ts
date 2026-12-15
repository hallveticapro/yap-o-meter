const SCREEN_READER_SETTLE_MS = 80;

export function focusAfterScreenChange(target: HTMLElement | null) {
  const initialFocus = document.activeElement;
  const timer = window.setTimeout(() => {
    if (document.activeElement === initialFocus) target?.focus();
  }, SCREEN_READER_SETTLE_MS);
  return () => window.clearTimeout(timer);
}
