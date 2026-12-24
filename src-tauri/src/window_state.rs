//! The remembered window positions, kept in `window-state.json` next to
//! `user-settings.json` in the app config directory.
//!
//! This file belongs to the Rust side alone. The frontend owns
//! `user-settings.json` and rewrites it whole on every change, so positions
//! (which change as the user drags the window) live in their own file rather
//! than having two writers on one.
//!
//! Each placement — `collapsed`, `strip`, `setup` — stores the window
//! rectangle in physical pixels of the virtual desktop. See `layout.rs` for why
//! physical: it is the only coordinate space shared by monitors with different
//! Windows scaling.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::layout::{Placement, Rect};

const FILE_NAME: &str = "window-state.json";
const VERSION: u32 = 1;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct WindowState {
    version: u32,
    /// Placement key -> the window rectangle last seen for that placement.
    positions: BTreeMap<String, Rect>,
}

impl Default for WindowState {
    fn default() -> Self {
        Self {
            version: VERSION,
            positions: BTreeMap::new(),
        }
    }
}

impl WindowState {
    pub fn get(&self, placement: Placement) -> Option<Rect> {
        self.positions.get(placement.key()).copied()
    }

    pub fn set(&mut self, placement: Placement, rect: Rect) {
        self.positions.insert(placement.key().to_string(), rect);
    }

    /// Parse the file's text. Anything unreadable — bad JSON, a version this
    /// build does not know, a nonsensical rectangle — is dropped, never fatal:
    /// the worst outcome is a window that opens centred.
    pub fn parse(text: &str) -> Self {
        let Ok(parsed) = serde_json::from_str::<WindowState>(text) else {
            return Self::default();
        };
        if parsed.version != VERSION {
            return Self::default();
        }
        let known = [Placement::Collapsed, Placement::Strip, Placement::Setup];
        let positions = parsed
            .positions
            .into_iter()
            .filter(|(key, rect)| {
                known.iter().any(|p| p.key() == key) && rect.width > 0 && rect.height > 0
            })
            .collect();
        Self {
            version: VERSION,
            positions,
        }
    }

    pub fn to_json(&self) -> String {
        // A map of integers cannot fail to serialise.
        let mut text = serde_json::to_string_pretty(self).unwrap_or_else(|_| "{}".to_string());
        text.push('\n');
        text
    }

    /// Read the state from `dir`, or start empty if there is none yet.
    pub fn load(dir: &Path) -> Self {
        match fs::read_to_string(dir.join(FILE_NAME)) {
            Ok(text) => Self::parse(&text),
            Err(_) => Self::default(),
        }
    }

    /// Write the state to `dir`. The text goes to a temporary file first and is
    /// then renamed into place, so an interrupted write cannot leave a
    /// half-written file behind.
    pub fn save(&self, dir: &Path) -> io::Result<()> {
        fs::create_dir_all(dir)?;
        let target = dir.join(FILE_NAME);
        let temp = dir.join(format!("{FILE_NAME}.tmp"));
        fs::write(&temp, self.to_json())?;
        fs::rename(&temp, &target)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starts_empty() {
        let state = WindowState::default();
        assert_eq!(state.get(Placement::Strip), None);
        assert_eq!(state.get(Placement::Collapsed), None);
        assert_eq!(state.get(Placement::Setup), None);
    }

    #[test]
    fn round_trips_through_json() {
        let mut state = WindowState::default();
        state.set(Placement::Strip, Rect::new(120, -900, 1175, 328));
        state.set(Placement::Collapsed, Rect::new(5000, 1280, 105, 105));
        let restored = WindowState::parse(&state.to_json());
        assert_eq!(restored, state);
        assert_eq!(restored.get(Placement::Strip), Some(Rect::new(120, -900, 1175, 328)));
        assert_eq!(restored.get(Placement::Setup), None);
    }

    #[test]
    fn a_later_position_replaces_the_earlier_one() {
        let mut state = WindowState::default();
        state.set(Placement::Setup, Rect::new(1, 2, 400, 660));
        state.set(Placement::Setup, Rect::new(30, 40, 400, 660));
        assert_eq!(state.get(Placement::Setup), Some(Rect::new(30, 40, 400, 660)));
    }

    #[test]
    fn unreadable_text_gives_an_empty_state() {
        assert_eq!(WindowState::parse("not json"), WindowState::default());
        assert_eq!(WindowState::parse("42"), WindowState::default());
        assert_eq!(WindowState::parse("{}"), WindowState::default());
    }

    #[test]
    fn an_unknown_version_gives_an_empty_state() {
        let text = r#"{"version": 99, "positions": {"strip": {"x": 1, "y": 2, "width": 3, "height": 4}}}"#;
        assert_eq!(WindowState::parse(text), WindowState::default());
    }

    #[test]
    fn unknown_placements_and_empty_rectangles_are_dropped() {
        let text = r#"{
            "version": 1,
            "positions": {
                "strip": {"x": 10, "y": 20, "width": 940, "height": 262},
                "sidebar": {"x": 0, "y": 0, "width": 100, "height": 100},
                "setup": {"x": 0, "y": 0, "width": 0, "height": 660}
            }
        }"#;
        let state = WindowState::parse(text);
        assert_eq!(state.get(Placement::Strip), Some(Rect::new(10, 20, 940, 262)));
        assert_eq!(state.get(Placement::Setup), None);
        assert_eq!(state.to_json().contains("sidebar"), false);
    }

    #[test]
    fn saves_and_loads_from_a_directory() {
        let dir = std::env::temp_dir().join(format!("aom-counters-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);

        assert_eq!(WindowState::load(&dir), WindowState::default());

        let mut state = WindowState::default();
        state.set(Placement::Collapsed, Rect::new(-40, 900, 84, 84));
        state.save(&dir).expect("save should create the directory and write the file");
        assert_eq!(WindowState::load(&dir), state);
        assert!(!dir.join("window-state.json.tmp").exists());

        fs::remove_dir_all(&dir).expect("test directory should be removable");
    }
}
