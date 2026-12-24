/**
 * Inline SVG glyphs for the window chrome — one 14x14 stroke set, drawn in the
 * current text colour. No external icon set is used (keeps the bundle tiny
 * and offline).
 */

import type { ReactNode } from 'react';

const PATHS = {
  close: <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" />,
  minus: <path d="M3 7h8" />,
  /** Outward arrows — switch to the expanded footprint. */
  expand: <path d="M8 3h3v3M11 3L7.6 6.4M6 11H3V8M3 11l3.4-3.4" />,
  /** Inward arrows — switch back to the default (compact) footprint. */
  collapse: <path d="M11 6.4H7.6V3M7.6 6.4L11 3M3 7.6h3.4V11M6.4 7.6L3 11" />,
  swap: <path d="M2 4.8h9.5L9 2.3M12 9.2H2.5L5 11.7" />,
  gear: (
    <>
      <circle cx="7" cy="7" r="2.1" />
      <path d="M7 1.4v1.9M7 10.7v1.9M1.4 7h1.9M10.7 7h1.9M3 3l1.4 1.4M9.6 9.6L11 11M3 11l1.4-1.4M9.6 4.4L11 3" />
    </>
  ),
  down: <path d="M3.5 5.5L7 9l3.5-3.5" />,
  up: <path d="M3.5 8.5L7 5l3.5 3.5" />,
  check: <path d="M3 7.4l2.6 2.6L11 4.4" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

/** A chrome glyph at `size` pixels. Decorative: the button carries the label. */
export function Icon({ name, size = 12 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
