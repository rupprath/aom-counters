/**
 * Colour theme — light, dark, or following Windows.
 *
 * Every colour in the stylesheets is a token (see `styles/design.css`), and the
 * two token sets are switched by one attribute on the root element:
 * `<html data-theme="light|dark">`. The `system` setting ("Match Windows") is
 * resolved here to one of those two from `prefers-color-scheme`, which the
 * webview keeps in step with the Windows app mode, and re-resolved live when
 * the user changes it.
 */

import type { ThemeSetting } from '../data/schema';

/** A theme the stylesheet actually has tokens for. */
export type ResolvedTheme = 'light' | 'dark';

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Which token set a theme setting means, given what the system prefers. */
export function resolveTheme(setting: ThemeSetting, systemPrefersDark: boolean): ResolvedTheme {
  if (setting === 'system') return systemPrefersDark ? 'dark' : 'light';
  return setting;
}

/** True when Windows (or the browser) is in dark mode right now. */
export function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(DARK_QUERY).matches;
}

/** Switch the page to a token set. */
export function applyTheme(theme: ResolvedTheme): void {
  document.documentElement.dataset.theme = theme;
}

/**
 * Apply a theme setting, and keep following the system while the setting is
 * `system`. Returns a function that stops following.
 */
export function followTheme(setting: ThemeSetting): () => void {
  applyTheme(resolveTheme(setting, systemPrefersDark()));
  if (setting !== 'system') return () => {};

  const query = window.matchMedia(DARK_QUERY);
  const onChange = (event: MediaQueryListEvent) => applyTheme(resolveTheme(setting, event.matches));
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
