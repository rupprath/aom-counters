//! Pure window-layout maths: the four footprints, the Auto size rule, and
//! where a window of a given footprint goes on a given set of monitors.
//!
//! Nothing here touches Tauri or the OS, so every rule is unit-tested below.
//!
//! Units. Windows gives every monitor its own display scaling, so "logical"
//! pixels are only meaningful per monitor. Everything that spans monitors —
//! window rectangles, monitor bounds, saved positions — is therefore in
//! PHYSICAL pixels of the virtual desktop, which is the one coordinate space
//! all monitors share. Logical pixels appear only inside a single monitor's
//! calculation: the footprint sizes and the Auto rule.

use serde::{Deserialize, Serialize};

/// Smallest and largest UI scale, and the step between the offered sizes.
pub const MIN_SCALE: f64 = 1.0;
pub const MAX_SCALE: f64 = 2.0;
pub const SCALE_STEP: f64 = 0.25;

/// Auto picks 100% for a work area this tall (logical px) and grows from there.
const AUTO_REFERENCE_HEIGHT: f64 = 1040.0;
/// Auto never lets the default strip take more than this share of the width.
const AUTO_MAX_WIDTH_SHARE: f64 = 0.9;

/// A rectangle in physical pixels of the virtual desktop.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Rect {
    pub const fn new(x: i32, y: i32, width: i32, height: i32) -> Self {
        Self { x, y, width, height }
    }

    /// Area shared with `other`, in square pixels (0 when they do not touch).
    fn overlap(&self, other: &Rect) -> i64 {
        let w = (self.x + self.width).min(other.x + other.width) - self.x.max(other.x);
        let h = (self.y + self.height).min(other.y + other.height) - self.y.max(other.y);
        if w <= 0 || h <= 0 {
            0
        } else {
            i64::from(w) * i64::from(h)
        }
    }
}

/// One connected monitor.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MonitorInfo {
    /// The whole screen, physical px.
    pub bounds: Rect,
    /// The screen minus the taskbar, physical px.
    pub work: Rect,
    /// Windows display scaling: physical px per logical px.
    pub scale_factor: f64,
    pub primary: bool,
}

impl MonitorInfo {
    /// The work area's size in logical pixels — what the Auto rule reads.
    fn work_logical(&self) -> (f64, f64) {
        (
            f64::from(self.work.width) / self.scale_factor,
            f64::from(self.work.height) / self.scale_factor,
        )
    }
}

/// The four window footprints. `Setup` is the pre-match picker and its
/// sub-screens; the other three are the in-match footprint ladder.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Setup,
    Collapsed,
    Default,
    Expanded,
}

impl Mode {
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "setup" => Some(Self::Setup),
            "collapsed" => Some(Self::Collapsed),
            "default" => Some(Self::Default),
            "expanded" => Some(Self::Expanded),
            _ => None,
        }
    }

    /// The footprint at 100%, in logical pixels.
    pub fn base_size(self) -> (f64, f64) {
        match self {
            Self::Setup => (400.0, 660.0),
            Self::Collapsed => (84.0, 84.0),
            Self::Default => (940.0, 262.0),
            Self::Expanded => (1300.0, 262.0),
        }
    }

    /// Which remembered position this footprint uses. The two strips share one.
    pub fn placement(self) -> Placement {
        match self {
            Self::Setup => Placement::Setup,
            Self::Collapsed => Placement::Collapsed,
            Self::Default | Self::Expanded => Placement::Strip,
        }
    }
}

/// The three separately remembered window positions.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Placement {
    Collapsed,
    Strip,
    Setup,
}

impl Placement {
    /// The key this placement is stored under in window-state.json.
    pub fn key(self) -> &'static str {
        match self {
            Self::Collapsed => "collapsed",
            Self::Strip => "strip",
            Self::Setup => "setup",
        }
    }
}

/// The user's size setting.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SizeSetting {
    Auto,
    Percent(u32),
}

impl SizeSetting {
    /// `None` is Auto; otherwise one of the offered steps (100..=200 by 25).
    pub fn from_percent(percent: Option<u32>) -> Result<Self, String> {
        match percent {
            None => Ok(Self::Auto),
            Some(p) if (100..=200).contains(&p) && p % 25 == 0 => Ok(Self::Percent(p)),
            Some(p) => Err(format!("unsupported size: {p}%")),
        }
    }
}

/// The Auto size for a monitor whose work area is `work_w` x `work_h` logical
/// pixels: height / 1040 rounded down to a 0.25 step and kept within 1.0–2.0,
/// then stepped down while the default strip would be wider than 90% of the
/// work area.
pub fn auto_scale(work_w: f64, work_h: f64) -> f64 {
    // The epsilon keeps a height that is an exact multiple (1040, 1300, ...)
    // from dropping a step through floating-point noise in physical / scaling.
    let steps = (work_h / AUTO_REFERENCE_HEIGHT / SCALE_STEP + 1e-9).floor();
    let mut scale = (steps * SCALE_STEP).clamp(MIN_SCALE, MAX_SCALE);
    let (strip_w, _) = Mode::Default.base_size();
    while scale > MIN_SCALE && strip_w * scale > work_w * AUTO_MAX_WIDTH_SHARE {
        scale -= SCALE_STEP;
    }
    scale
}

/// A scale as the whole percentage shown to the user (1.25 -> 125).
pub fn percent(scale: f64) -> u32 {
    (scale * 100.0).round() as u32
}

/// Where a window goes and how big it is.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Plan {
    /// The UI scale to apply (webview zoom): 1.0, 1.25, ... 2.0.
    pub scale: f64,
    /// What Auto picks on this monitor, whatever the setting is.
    pub auto_scale: f64,
    /// Index into the monitor list of the monitor the window goes on.
    pub monitor: usize,
    /// The window rectangle, physical px. Always inside the monitor's work area.
    pub rect: Rect,
}

/// The monitor that shows the most of `rect`, if any shows it at all.
fn monitor_showing(rect: &Rect, monitors: &[MonitorInfo]) -> Option<usize> {
    monitors
        .iter()
        .enumerate()
        .map(|(index, monitor)| (index, monitor.bounds.overlap(rect)))
        .filter(|(_, area)| *area > 0)
        .max_by_key(|(_, area)| *area)
        .map(|(index, _)| index)
}

/// The primary monitor, or the first one if none is flagged primary.
fn primary_monitor(monitors: &[MonitorInfo]) -> Option<usize> {
    if monitors.is_empty() {
        return None;
    }
    Some(monitors.iter().position(|m| m.primary).unwrap_or(0))
}

/// Keep a span of `len` starting at `pos` inside `[lo, lo + span]`. A span
/// that is too long to fit starts at `lo`.
fn clamp_axis(pos: i32, len: i32, lo: i32, span: i32) -> i32 {
    pos.clamp(lo, lo + (span - len).max(0))
}

/// Decide the window rectangle and UI scale for `mode`.
///
/// Position, in order of preference:
///   1. `saved` — the position remembered for this placement — if any part of
///      it is on a monitor that is still connected;
///   2. `current` — keep the window's present top-left corner;
///   3. the centre of the primary monitor's work area.
///
/// The scale comes from `size` (Auto is evaluated for the chosen monitor). The
/// window is then sized to footprint x scale, shrunk if necessary to fit the
/// monitor's work area, and moved the minimum distance needed to lie wholly
/// inside it. Returns `None` only when there is no monitor at all.
pub fn plan_window(
    mode: Mode,
    size: SizeSetting,
    saved: Option<Rect>,
    current: Option<Rect>,
    monitors: &[MonitorInfo],
) -> Option<Plan> {
    let saved_spot = saved.and_then(|rect| monitor_showing(&rect, monitors).map(|m| (m, rect)));
    let current_spot = || {
        current.and_then(|rect| {
            monitor_showing(&rect, monitors)
                .or_else(|| primary_monitor(monitors))
                .map(|m| (m, rect))
        })
    };

    let (index, corner) = match saved_spot.or_else(current_spot) {
        Some((index, rect)) => (index, Some((rect.x, rect.y))),
        None => (primary_monitor(monitors)?, None),
    };
    let monitor = &monitors[index];
    let work = monitor.work;

    let (work_w, work_h) = monitor.work_logical();
    let auto = auto_scale(work_w, work_h);
    let scale = match size {
        SizeSetting::Auto => auto,
        SizeSetting::Percent(p) => f64::from(p) / 100.0,
    };

    // Footprint x scale, in this monitor's physical pixels, never larger than
    // its work area. A clamped window shows less of the (still scaled) UI and
    // the content scrolls.
    let (base_w, base_h) = mode.base_size();
    let width = ((base_w * scale * monitor.scale_factor).round() as i32).min(work.width);
    let height = ((base_h * scale * monitor.scale_factor).round() as i32).min(work.height);

    let (x, y) = match corner {
        Some((x, y)) => (
            clamp_axis(x, width, work.x, work.width),
            clamp_axis(y, height, work.y, work.height),
        ),
        None => (
            work.x + (work.width - width) / 2,
            work.y + (work.height - height) / 2,
        ),
    };

    Some(Plan {
        scale,
        auto_scale: auto,
        monitor: index,
        rect: Rect::new(x, y, width, height),
    })
}

/// What to remember as a placement's position, given where its window is now.
///
/// `placed` is where the app itself last put the window. If the window is
/// still exactly there, the user has not moved it, and what is already
/// remembered stands — it may be a spot the window could not fully take at its
/// present size: a strip docked at the right edge is shifted left while it is
/// expanded, and should go back to the edge when it shrinks again. Once the
/// user moves the window, where they put it is what counts.
pub fn position_to_remember(
    current: Rect,
    placed: Option<Rect>,
    remembered: Option<Rect>,
) -> Rect {
    match remembered {
        Some(kept) if placed == Some(current) => kept,
        _ => current,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A monitor at 100% Windows scaling with a 48px taskbar at the bottom.
    fn monitor(x: i32, y: i32, width: i32, height: i32, primary: bool) -> MonitorInfo {
        scaled_monitor(x, y, width, height, 1.0, primary)
    }

    /// A monitor of `width` x `height` physical px at the given Windows
    /// scaling, with a taskbar 48 logical px tall at the bottom.
    fn scaled_monitor(
        x: i32,
        y: i32,
        width: i32,
        height: i32,
        scale_factor: f64,
        primary: bool,
    ) -> MonitorInfo {
        let taskbar = (48.0 * scale_factor).round() as i32;
        MonitorInfo {
            bounds: Rect::new(x, y, width, height),
            work: Rect::new(x, y, width, height - taskbar),
            scale_factor,
            primary,
        }
    }

    fn inside(rect: &Rect, work: &Rect) -> bool {
        rect.x >= work.x
            && rect.y >= work.y
            && rect.x + rect.width <= work.x + work.width
            && rect.y + rect.height <= work.y + work.height
    }

    #[test]
    fn footprints_at_100_percent() {
        assert_eq!(Mode::Setup.base_size(), (400.0, 660.0));
        assert_eq!(Mode::Collapsed.base_size(), (84.0, 84.0));
        assert_eq!(Mode::Default.base_size(), (940.0, 262.0));
        assert_eq!(Mode::Expanded.base_size(), (1300.0, 262.0));
    }

    #[test]
    fn mode_names_round_trip() {
        assert_eq!(Mode::parse("setup"), Some(Mode::Setup));
        assert_eq!(Mode::parse("collapsed"), Some(Mode::Collapsed));
        assert_eq!(Mode::parse("default"), Some(Mode::Default));
        assert_eq!(Mode::parse("expanded"), Some(Mode::Expanded));
        assert_eq!(Mode::parse("gigantic"), None);
    }

    #[test]
    fn both_strips_share_one_placement() {
        assert_eq!(Mode::Default.placement(), Placement::Strip);
        assert_eq!(Mode::Expanded.placement(), Placement::Strip);
        assert_eq!(Mode::Collapsed.placement(), Placement::Collapsed);
        assert_eq!(Mode::Setup.placement(), Placement::Setup);
    }

    #[test]
    fn auto_matches_the_approved_table_for_full_screens() {
        assert_eq!(auto_scale(1280.0, 720.0), 1.0);
        assert_eq!(auto_scale(1366.0, 768.0), 1.0);
        assert_eq!(auto_scale(1920.0, 1080.0), 1.0);
        assert_eq!(auto_scale(2560.0, 1440.0), 1.25);
        assert_eq!(auto_scale(5120.0, 1440.0), 1.25);
        assert_eq!(auto_scale(3840.0, 2160.0), 2.0);
    }

    #[test]
    fn auto_matches_the_approved_table_with_a_taskbar() {
        // The same screens minus a 48px taskbar, which is what the app sees.
        assert_eq!(auto_scale(1280.0, 672.0), 1.0);
        assert_eq!(auto_scale(1366.0, 720.0), 1.0);
        assert_eq!(auto_scale(1920.0, 1032.0), 1.0);
        assert_eq!(auto_scale(2560.0, 1392.0), 1.25);
        assert_eq!(auto_scale(5120.0, 1392.0), 1.25);
        assert_eq!(auto_scale(3840.0, 2112.0), 2.0);
    }

    #[test]
    fn auto_counts_windows_scaling() {
        // 4K at 150% is 2560x1440 logical: the same answer as a 1440p monitor.
        let four_k_150 = scaled_monitor(0, 0, 3840, 2160, 1.5, true);
        let (w, h) = four_k_150.work_logical();
        assert_eq!(auto_scale(w, h), 1.25);
        // 1080p laptop at 150% is 1280x720 logical.
        let laptop = scaled_monitor(0, 0, 1920, 1080, 1.5, true);
        let (w, h) = laptop.work_logical();
        assert_eq!(auto_scale(w, h), 1.0);
    }

    #[test]
    fn auto_rounds_down_to_a_quarter_step_within_bounds() {
        assert_eq!(auto_scale(4000.0, 1040.0), 1.0);
        assert_eq!(auto_scale(4000.0, 1299.0), 1.0);
        assert_eq!(auto_scale(4000.0, 1300.0), 1.25);
        assert_eq!(auto_scale(4000.0, 1560.0), 1.5);
        assert_eq!(auto_scale(4000.0, 1820.0), 1.75);
        assert_eq!(auto_scale(4000.0, 2080.0), 2.0);
        assert_eq!(auto_scale(8000.0, 4320.0), 2.0);
        assert_eq!(auto_scale(800.0, 400.0), 1.0);
    }

    #[test]
    fn auto_steps_down_when_the_strip_would_be_too_wide() {
        // A tall, narrow (portrait) monitor: height alone would give 175%.
        assert_eq!(auto_scale(1080.0, 1872.0), 1.0);
        // 940 x 1.5 = 1410 fits within 90% of 1600 (1440); 1.75 does not.
        assert_eq!(auto_scale(1600.0, 2000.0), 1.5);
        // Never below 100%, even when the strip cannot fit at all.
        assert_eq!(auto_scale(900.0, 2000.0), 1.0);
    }

    #[test]
    fn size_setting_accepts_only_the_offered_steps() {
        assert_eq!(SizeSetting::from_percent(None), Ok(SizeSetting::Auto));
        for p in [100, 125, 150, 175, 200] {
            assert_eq!(SizeSetting::from_percent(Some(p)), Ok(SizeSetting::Percent(p)));
        }
        for p in [0, 50, 99, 110, 225, 400] {
            assert!(SizeSetting::from_percent(Some(p)).is_err(), "{p} should be rejected");
        }
    }

    #[test]
    fn percent_rounds_to_whole_numbers() {
        assert_eq!(percent(1.0), 100);
        assert_eq!(percent(1.25), 125);
        assert_eq!(percent(1.75), 175);
        assert_eq!(percent(2.0), 200);
    }

    #[test]
    fn first_launch_centres_on_the_primary_monitor() {
        let monitors = [monitor(-1920, 0, 1920, 1080, false), monitor(0, 0, 1920, 1080, true)];
        let plan = plan_window(Mode::Setup, SizeSetting::Auto, None, None, &monitors).unwrap();
        assert_eq!(plan.monitor, 1);
        assert_eq!(plan.scale, 1.0);
        assert_eq!(plan.rect, Rect::new((1920 - 400) / 2, (1032 - 660) / 2, 400, 660));
    }

    #[test]
    fn window_takes_footprint_times_scale() {
        let monitors = [monitor(0, 0, 2560, 1440, true)];
        for (mode, w, h) in [
            (Mode::Setup, 500, 825),
            (Mode::Collapsed, 105, 105),
            (Mode::Default, 1175, 328), // 327.5 rounds up
            (Mode::Expanded, 1625, 328),
        ] {
            let plan = plan_window(mode, SizeSetting::Auto, None, None, &monitors).unwrap();
            assert_eq!(plan.scale, 1.25);
            assert_eq!((plan.rect.width, plan.rect.height), (w, h), "{mode:?}");
        }
        let fixed =
            plan_window(Mode::Default, SizeSetting::Percent(100), None, None, &monitors).unwrap();
        assert_eq!((fixed.scale, fixed.auto_scale), (1.0, 1.25));
        assert_eq!((fixed.rect.width, fixed.rect.height), (940, 262));
    }

    #[test]
    fn a_pip_parked_in_the_corner_expands_on_screen() {
        let monitors = [monitor(0, 0, 1920, 1080, true)];
        let work = monitors[0].work;
        // The pip sits flush in the bottom-right corner of the work area.
        let pip = Rect::new(1920 - 84, 1032 - 84, 84, 84);
        for mode in [Mode::Default, Mode::Expanded, Mode::Setup] {
            let plan = plan_window(mode, SizeSetting::Auto, None, Some(pip), &monitors).unwrap();
            assert!(inside(&plan.rect, &work), "{mode:?} at {:?}", plan.rect);
        }
        // It moves only as far as it has to: the strip ends flush in the corner.
        let strip =
            plan_window(Mode::Default, SizeSetting::Auto, None, Some(pip), &monitors).unwrap();
        assert_eq!(strip.rect, Rect::new(1920 - 940, 1032 - 262, 940, 262));
    }

    #[test]
    fn a_window_that_already_fits_keeps_its_corner() {
        let monitors = [monitor(0, 0, 1920, 1080, true)];
        let strip = Rect::new(100, 200, 940, 262);
        let plan =
            plan_window(Mode::Expanded, SizeSetting::Auto, None, Some(strip), &monitors).unwrap();
        assert_eq!(plan.rect, Rect::new(100, 200, 1300, 262));
    }

    #[test]
    fn a_window_dragged_partly_off_screen_is_pulled_back_in() {
        let monitors = [monitor(0, 0, 1920, 1080, true)];
        let strip = Rect::new(-300, -40, 940, 262);
        let plan =
            plan_window(Mode::Default, SizeSetting::Auto, None, Some(strip), &monitors).unwrap();
        assert_eq!(plan.rect, Rect::new(0, 0, 940, 262));
    }

    #[test]
    fn a_remembered_position_wins_over_the_current_one() {
        let monitors = [monitor(0, 0, 1920, 1080, true)];
        let saved = Rect::new(40, 60, 940, 262);
        let pip = Rect::new(1800, 900, 84, 84);
        let plan =
            plan_window(Mode::Default, SizeSetting::Auto, Some(saved), Some(pip), &monitors)
                .unwrap();
        assert_eq!(plan.rect, saved);
    }

    #[test]
    fn a_window_the_user_has_not_moved_keeps_what_was_remembered() {
        let docked = Rect::new(980, 770, 940, 262);
        let shifted = Rect::new(620, 770, 1300, 262);
        // Still where the app put it: the remembered spot stands.
        assert_eq!(position_to_remember(shifted, Some(shifted), Some(docked)), docked);
        // The user dragged it: where it is now is what counts.
        let dragged = Rect::new(300, 100, 1300, 262);
        assert_eq!(position_to_remember(dragged, Some(shifted), Some(docked)), dragged);
        // Nothing remembered yet, or nothing placed yet: remember where it is.
        assert_eq!(position_to_remember(shifted, Some(shifted), None), shifted);
        assert_eq!(position_to_remember(shifted, None, Some(docked)), shifted);
    }

    #[test]
    fn a_strip_docked_at_the_right_edge_returns_there_after_expanding() {
        let monitors = [monitor(0, 0, 1920, 1080, true)];
        // The default strip sits flush in the bottom-right corner.
        let docked = Rect::new(1920 - 940, 1032 - 262, 940, 262);

        // Expanding: there is no room to the right, so it is shifted left.
        let expanded =
            plan_window(Mode::Expanded, SizeSetting::Auto, Some(docked), Some(docked), &monitors)
                .unwrap();
        assert_eq!(expanded.rect, Rect::new(1920 - 1300, 1032 - 262, 1300, 262));

        // The app shifted it, not the user, so the docked spot is still the
        // one remembered — and collapsing puts the strip back on it.
        let kept = position_to_remember(expanded.rect, Some(expanded.rect), Some(docked));
        assert_eq!(kept, docked);
        let collapsed = plan_window(
            Mode::Default,
            SizeSetting::Auto,
            Some(kept),
            Some(expanded.rect),
            &monitors,
        )
        .unwrap();
        assert_eq!(collapsed.rect, docked);
    }

    #[test]
    fn a_remembered_position_on_a_second_monitor_is_restored() {
        // The second monitor sits above the primary, at negative y.
        let monitors = [monitor(0, -1440, 5120, 1440, false), monitor(0, 0, 5120, 1440, true)];
        let saved = Rect::new(3000, -700, 1175, 328);
        let plan =
            plan_window(Mode::Default, SizeSetting::Auto, Some(saved), None, &monitors).unwrap();
        assert_eq!(plan.monitor, 0);
        assert_eq!(plan.rect, saved);
    }

    #[test]
    fn a_position_on_a_disconnected_monitor_is_not_restored_at_launch() {
        // Saved on a monitor to the right that is no longer there.
        let monitors = [monitor(0, 0, 1920, 1080, true)];
        let saved = Rect::new(2500, 300, 940, 262);
        let plan =
            plan_window(Mode::Default, SizeSetting::Auto, Some(saved), None, &monitors).unwrap();
        assert_eq!(plan.monitor, 0);
        assert_eq!(plan.rect, Rect::new((1920 - 940) / 2, (1032 - 262) / 2, 940, 262));
    }

    #[test]
    fn a_position_on_a_disconnected_monitor_falls_back_to_the_current_corner() {
        // On a footprint change the window stays where it is instead.
        let monitors = [monitor(0, 0, 1920, 1080, true)];
        let saved = Rect::new(2500, 300, 84, 84);
        let strip = Rect::new(200, 100, 940, 262);
        let plan =
            plan_window(Mode::Collapsed, SizeSetting::Auto, Some(saved), Some(strip), &monitors)
                .unwrap();
        assert_eq!(plan.rect, Rect::new(200, 100, 84, 84));
    }

    #[test]
    fn a_remembered_position_is_clamped_if_the_monitor_shrank() {
        // Same place, but the monitor now runs at a lower resolution.
        let monitors = [monitor(0, 0, 1366, 768, true)];
        let saved = Rect::new(900, 600, 940, 262);
        let plan =
            plan_window(Mode::Default, SizeSetting::Auto, Some(saved), None, &monitors).unwrap();
        assert!(inside(&plan.rect, &monitors[0].work));
        assert_eq!(plan.rect, Rect::new(1366 - 940, 720 - 262, 940, 262));
    }

    #[test]
    fn a_window_on_no_monitor_at_all_lands_on_the_primary() {
        let monitors = [monitor(0, 0, 1920, 1080, true)];
        let lost = Rect::new(5000, 5000, 84, 84);
        let plan =
            plan_window(Mode::Collapsed, SizeSetting::Auto, None, Some(lost), &monitors).unwrap();
        assert!(inside(&plan.rect, &monitors[0].work));
    }

    #[test]
    fn a_fixed_size_too_big_for_the_screen_is_clamped_to_the_work_area() {
        let monitors = [monitor(0, 0, 1366, 768, true)];
        let work = monitors[0].work;
        let strip =
            plan_window(Mode::Expanded, SizeSetting::Percent(200), None, None, &monitors).unwrap();
        assert_eq!(strip.scale, 2.0);
        assert_eq!((strip.rect.width, strip.rect.height), (1366, 524));
        assert!(inside(&strip.rect, &work));

        let setup =
            plan_window(Mode::Setup, SizeSetting::Percent(200), None, None, &monitors).unwrap();
        assert_eq!((setup.rect.width, setup.rect.height), (800, 720));
        assert!(inside(&setup.rect, &work));
    }

    #[test]
    fn no_size_or_footprint_ever_leaves_the_work_area() {
        let screens = [
            (1280, 720, 1.0),
            (1366, 768, 1.0),
            (1920, 1080, 1.0),
            (1920, 1080, 1.5),
            (2560, 1440, 1.0),
            (5120, 1440, 1.0),
            (3840, 2160, 1.0),
            (3840, 2160, 1.5),
            (1080, 1920, 1.0),
        ];
        let sizes = [
            SizeSetting::Auto,
            SizeSetting::Percent(100),
            SizeSetting::Percent(125),
            SizeSetting::Percent(150),
            SizeSetting::Percent(175),
            SizeSetting::Percent(200),
        ];
        for (w, h, sf) in screens {
            let monitors = [scaled_monitor(0, 0, w, h, sf, true)];
            let work = monitors[0].work;
            // Start from a pip in each corner, and from first launch.
            let corners = [
                None,
                Some(Rect::new(0, 0, 84, 84)),
                Some(Rect::new(w - 84, 0, 84, 84)),
                Some(Rect::new(0, h - 84, 84, 84)),
                Some(Rect::new(w - 84, h - 84, 84, 84)),
            ];
            for size in sizes {
                for mode in [Mode::Setup, Mode::Collapsed, Mode::Default, Mode::Expanded] {
                    for current in corners {
                        let plan = plan_window(mode, size, None, current, &monitors).unwrap();
                        assert!(
                            inside(&plan.rect, &work),
                            "{mode:?} {size:?} on {w}x{h}@{sf} from {current:?}: {:?}",
                            plan.rect
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn mixed_scaling_uses_the_target_monitors_factor() {
        // A 1080p monitor at 100% next to a 4K monitor at 150%.
        let monitors = [
            scaled_monitor(0, 0, 1920, 1080, 1.0, true),
            scaled_monitor(1920, 0, 3840, 2160, 1.5, false),
        ];
        // Remembered on the 4K monitor: Auto is 125% there (2560x1392 logical),
        // and one logical pixel is 1.5 physical ones.
        let saved = Rect::new(2400, 500, 1763, 491);
        let on_4k =
            plan_window(Mode::Default, SizeSetting::Auto, Some(saved), None, &monitors).unwrap();
        assert_eq!(on_4k.monitor, 1);
        assert_eq!(on_4k.scale, 1.25);
        assert_eq!(on_4k.rect, Rect::new(2400, 500, 1763, 491)); // 940 x 1.25 x 1.5 = 1762.5

        // The same footprint on the 1080p monitor is 100% and 940 physical px.
        let on_1080 = plan_window(
            Mode::Default,
            SizeSetting::Auto,
            Some(Rect::new(100, 100, 940, 262)),
            None,
            &monitors,
        )
        .unwrap();
        assert_eq!(on_1080.monitor, 0);
        assert_eq!(on_1080.scale, 1.0);
        assert_eq!(on_1080.rect, Rect::new(100, 100, 940, 262));
    }

    #[test]
    fn a_window_straddling_two_monitors_goes_to_the_one_showing_more_of_it() {
        let monitors = [monitor(0, 0, 1920, 1080, true), monitor(1920, 0, 1920, 1080, false)];
        // 300px on the left monitor, 640px on the right one.
        let straddling = Rect::new(1620, 100, 940, 262);
        let plan = plan_window(Mode::Default, SizeSetting::Auto, None, Some(straddling), &monitors)
            .unwrap();
        assert_eq!(plan.monitor, 1);
        assert_eq!(plan.rect, Rect::new(1920, 100, 940, 262));
    }

    #[test]
    fn no_monitors_means_no_plan() {
        assert_eq!(plan_window(Mode::Setup, SizeSetting::Auto, None, None, &[]), None);
    }
}
