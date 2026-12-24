/**
 * Shared window chrome for the borderless overlay.
 *
 * `Grip` is the six-dot drag handle used by every footprint. `WinTitlebar` is
 * the full title bar — grip, title, an optional Settings button, and close —
 * shared by the setup-time screens (Setup, Settings, Customize, About). The
 * Strip view has its own richer bar and only reuses `Grip`.
 */

import { Icon } from './icons';
import { WinButton } from './WinButton';

/** The six-dot drag handle. The whole element is a Tauri drag region. */
export function Grip() {
  return (
    <span className="grip" data-tauri-drag-region>
      <svg width="8" height="13" viewBox="0 0 8 13" fill="currentColor" aria-hidden="true">
        <circle cx="1.5" cy="1.5" r="1.5" />
        <circle cx="6.5" cy="1.5" r="1.5" />
        <circle cx="1.5" cy="6.5" r="1.5" />
        <circle cx="6.5" cy="6.5" r="1.5" />
        <circle cx="1.5" cy="11.5" r="1.5" />
        <circle cx="6.5" cy="11.5" r="1.5" />
      </svg>
    </span>
  );
}

interface WinTitlebarProps {
  title: string;
  onClose: () => void;
  /** Shows the gear button that opens the Settings screen. */
  onSettings?: () => void;
}

/** A `win-titlebar`: drag grip, title, and the window buttons. */
export function WinTitlebar({ title, onClose, onSettings }: WinTitlebarProps) {
  return (
    <div className="win-titlebar" data-tauri-drag-region>
      <Grip />
      <span className="win-title" data-tauri-drag-region>
        {title}
      </span>
      <div className="win-actions">
        {onSettings && (
          <WinButton title="Settings" onClick={onSettings}>
            <Icon name="gear" size={14} />
          </WinButton>
        )}
        <WinButton title="Close" kind="close" onClick={onClose}>
          <Icon name="close" size={13} />
        </WinButton>
      </div>
    </div>
  );
}
