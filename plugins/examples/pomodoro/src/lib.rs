//! Pomodoro Clock — first-party showcase leaf & ambient time instrument.
//!
//! Features:
//!   - Dynamic custom leaf registration (`ui::register_leaf`) with bundled `ui/` (ADR-057/058)
//!   - Commands (`ui::register_command` & `ui::open_leaf`)
//!   - Status bar indication (`ui::add_status_bar`)
//!   - Persistent state (`storage::kv`)
//!   - Tick-driven timer engine and 2-way event bridge (`events::emit` / `events::on`)

use basalt_plugin_sdk::generate_plugin;
use serde::{Deserialize, Serialize};

generate_plugin!();

use basalt::plugin::{events, logging, storage, ui};
use exports::basalt::plugin::plugin::Guest;

pub const LEAF_TYPE: &str = "basalt.pomodoro.clock";
pub const LEAF_NAME: &str = "Pomodoro Clock";
pub const LEAF_ICON: &str = "clock";
pub const PLUGIN_ID: &str = "basalt.pomodoro";

fn leaf_channel() -> String {
    format!("{PLUGIN_ID}:leaf:{LEAF_TYPE}")
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PomodoroPhase {
    Focus,
    ShortBreak,
    LongBreak,
}

impl PomodoroPhase {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Focus => "focus",
            Self::ShortBreak => "shortBreak",
            Self::LongBreak => "longBreak",
        }
    }

    pub fn from_str(s: &str) -> Self {
        match s {
            "shortBreak" => Self::ShortBreak,
            "longBreak" => Self::LongBreak,
            _ => Self::Focus,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PomodoroState {
    pub phase: PomodoroPhase,
    pub remaining: u32,
    pub focus_duration: u32,
    pub short_break_duration: u32,
    pub long_break_duration: u32,
    pub running: bool,
    pub completed_pomodoros: u32,
    pub mode: String,
    pub bg_theme: String,
    pub ambient_sound: String,
    pub sound_enabled: bool,
    pub sound_volume: u32,
}

impl Default for PomodoroState {
    fn default() -> Self {
        Self {
            phase: PomodoroPhase::Focus,
            remaining: 25 * 60,
            focus_duration: 25 * 60,
            short_break_duration: 5 * 60,
            long_break_duration: 15 * 60,
            running: false,
            completed_pomodoros: 0,
            mode: "clock".to_string(),
            bg_theme: "celestial".to_string(),
            ambient_sound: "none".to_string(),
            sound_enabled: true,
            sound_volume: 50,
        }
    }
}

impl PomodoroState {
    pub fn load() -> Self {
        let mut state = Self::default();

        if let Some(dur) = storage::get("duration")
            .or_else(|| storage::get("focus_duration"))
            .and_then(|v| v.parse::<u32>().ok())
        {
            state.focus_duration = dur.max(60);
        }
        if let Some(dur) = storage::get("short_break_duration").and_then(|v| v.parse::<u32>().ok()) {
            state.short_break_duration = dur.max(60);
        }
        if let Some(dur) = storage::get("long_break_duration").and_then(|v| v.parse::<u32>().ok()) {
            state.long_break_duration = dur.max(60);
        }
        if let Some(p) = storage::get("phase") {
            state.phase = PomodoroPhase::from_str(&p);
        }
        let default_rem = state.duration_for_phase(&state.phase);
        state.remaining = storage::get("remaining")
            .and_then(|v| v.parse::<u32>().ok())
            .unwrap_or(default_rem);
        state.running = storage::get("running").map(|v| v == "1").unwrap_or(false);
        state.completed_pomodoros = storage::get("completed")
            .and_then(|v| v.parse::<u32>().ok())
            .unwrap_or(0);
        if let Some(m) = storage::get("mode") {
            state.mode = m;
        }
        if let Some(bg) = storage::get("bg_theme") {
            state.bg_theme = bg;
        }
        if let Some(s) = storage::get("ambient_sound") {
            state.ambient_sound = s;
        }
        state.sound_enabled = storage::get("sound_enabled").map(|v| v != "0").unwrap_or(true);
        state.sound_volume = storage::get("sound_volume")
            .and_then(|v| v.parse::<u32>().ok())
            .unwrap_or(50);

        state
    }

    pub fn persist(&self) {
        storage::set("duration", &self.focus_duration.to_string());
        storage::set("focus_duration", &self.focus_duration.to_string());
        storage::set("short_break_duration", &self.short_break_duration.to_string());
        storage::set("long_break_duration", &self.long_break_duration.to_string());
        storage::set("phase", self.phase.as_str());
        storage::set("remaining", &self.remaining.to_string());
        storage::set("running", if self.running { "1" } else { "0" });
        storage::set("completed", &self.completed_pomodoros.to_string());
        storage::set("mode", &self.mode);
        storage::set("bg_theme", &self.bg_theme);
        storage::set("ambient_sound", &self.ambient_sound);
        storage::set("sound_enabled", if self.sound_enabled { "1" } else { "0" });
        storage::set("sound_volume", &self.sound_volume.to_string());
    }

    pub fn duration_for_phase(&self, phase: &PomodoroPhase) -> u32 {
        match phase {
            PomodoroPhase::Focus => self.focus_duration,
            PomodoroPhase::ShortBreak => self.short_break_duration,
            PomodoroPhase::LongBreak => self.long_break_duration,
        }
    }

    pub fn toggle_running(&mut self) {
        self.running = !self.running;
    }

    pub fn reset_current_phase(&mut self) {
        self.remaining = self.duration_for_phase(&self.phase);
        self.running = false;
    }

    pub fn skip_phase(&mut self) {
        match self.phase {
            PomodoroPhase::Focus => {
                self.completed_pomodoros += 1;
                if self.completed_pomodoros % 4 == 0 {
                    self.phase = PomodoroPhase::LongBreak;
                } else {
                    self.phase = PomodoroPhase::ShortBreak;
                }
            }
            PomodoroPhase::ShortBreak | PomodoroPhase::LongBreak => {
                self.phase = PomodoroPhase::Focus;
            }
        }
        self.remaining = self.duration_for_phase(&self.phase);
        self.running = false;
    }

    pub fn set_phase(&mut self, phase: PomodoroPhase) {
        self.phase = phase;
        self.remaining = self.duration_for_phase(&self.phase);
        self.running = false;
    }

    pub fn update_status_bar(&self) {
        if self.running {
            let icon = match self.phase {
                PomodoroPhase::Focus => "🍅",
                PomodoroPhase::ShortBreak => "☕",
                PomodoroPhase::LongBreak => "🌴",
            };
            ui::add_status_bar(
                &format!("{icon} {} ({})", format_duration(self.remaining), self.phase.as_str()),
                "Pomodoro Clock",
            );
        } else if self.remaining < self.duration_for_phase(&self.phase) {
            ui::add_status_bar(
                &format!("⏸ {} ({})", format_duration(self.remaining), self.phase.as_str()),
                "Pomodoro Clock (Paused)",
            );
        } else {
            ui::add_status_bar("⏰ Pomodoro Clock", "Click to open Pomodoro Clock");
        }
    }

    pub fn to_json_snapshot(&self) -> serde_json::Value {
        serde_json::to_value(self).unwrap_or(serde_json::Value::Null)
    }
}

fn emit_snapshot(state: &PomodoroState, reason: &str) {
    let payload = state.to_json_snapshot().to_string();
    let _ = events::emit(&leaf_channel(), &payload);
    let _ = reason;
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "kebab-case")]
enum UiAction {
    Toggle,
    Start,
    Pause,
    Reset,
    Skip,
    SetPhase { phase: String },
    SetMode { mode: String },
    SetDurations { focus: u32, short_break: u32, long_break: u32 },
    SetBg { bg: String },
    SetSound { sound: String, enabled: Option<bool>, volume: Option<u32> },
}

struct PomodoroPlugin;

impl Guest for PomodoroPlugin {
    fn init() {
        logging::log_info("Pomodoro Clock initializing");

        // 1. Register dynamic main-pane leaf (ADR-057/ADR-058)
        ui::register_leaf(LEAF_TYPE, LEAF_NAME, &[], LEAF_ICON);

        // 2. Register palette commands
        ui::register_command("pomodoro:open", "Open Pomodoro Clock");
        ui::register_command("pomodoro:start", "Start pomodoro");
        ui::register_command("pomodoro:stop", "Stop pomodoro");
        ui::register_command("pomodoro:reset", "Reset pomodoro");

        // 3. Status bar
        ui::add_status_bar("🍅 idle", "Pomodoro timer");

        // 4. Subscriptions
        let _ = events::on("tick:second");
        let _ = events::on(&format!("{PLUGIN_ID}:ui:request"));
        let _ = events::on(&format!("{PLUGIN_ID}:ui:action"));

        let state = PomodoroState::load();
        emit_snapshot(&state, "boot");
    }

    fn deinit() {
        logging::log_info("Pomodoro Clock unloaded");
    }

    fn handle_command(command_id: String) {
        let mut state = PomodoroState::load();
        match command_id.as_str() {
            "pomodoro:open" | "basalt.pomodoro:open" => {
                if let Err(e) = ui::open_leaf(LEAF_TYPE) {
                    logging::log_error(&format!("failed to open leaf: {e}"));
                }
            }
            "pomodoro:start" | "basalt.pomodoro:start" => {
                state.running = true;
                state.persist();
                ui::show_notice("Pomodoro started", Some(2000));
                state.update_status_bar();
                emit_snapshot(&state, "command:start");
            }
            "pomodoro:stop" | "basalt.pomodoro:stop" => {
                state.running = false;
                state.persist();
                ui::show_notice("Pomodoro stopped", Some(2000));
                state.update_status_bar();
                emit_snapshot(&state, "command:stop");
            }
            "pomodoro:reset" | "basalt.pomodoro:reset" => {
                state.reset_current_phase();
                state.persist();
                state.update_status_bar();
                emit_snapshot(&state, "command:reset");
            }
            "pomodoro:skip" | "basalt.pomodoro:skip" => {
                state.skip_phase();
                state.persist();
                state.update_status_bar();
                emit_snapshot(&state, "command:skip");
            }
            _ => logging::log_warn(&format!("unknown command: {command_id}")),
        }
    }

    fn handle_event(name: String, payload: String) {
        let mut state = PomodoroState::load();

        if name == "tick:second" {
            if state.running {
                if state.remaining <= 1 {
                    let prev_was_focus = state.phase == PomodoroPhase::Focus;
                    state.skip_phase();
                    state.persist();
                    if prev_was_focus {
                        ui::show_notice("🍅 Pomodoro complete — take a break!", Some(5000));
                        let _ = events::emit(&format!("{PLUGIN_ID}:complete"), "{}");
                    } else {
                        ui::show_notice("🔔 Break complete — ready to focus?", Some(5000));
                        let _ = events::emit(&format!("{PLUGIN_ID}:break-complete"), "{}");
                    }
                } else {
                    state.remaining -= 1;
                    state.persist();
                }
                state.update_status_bar();
                emit_snapshot(&state, "tick");
            }
        } else if name == format!("{PLUGIN_ID}:ui:request") {
            emit_snapshot(&state, "request");
        } else if name == format!("{PLUGIN_ID}:ui:action") {
            if let Ok(action) = serde_json::from_str::<UiAction>(&payload) {
                match action {
                    UiAction::Toggle => {
                        state.toggle_running();
                        state.persist();
                    }
                    UiAction::Start => {
                        state.running = true;
                        state.persist();
                    }
                    UiAction::Pause => {
                        state.running = false;
                        state.persist();
                    }
                    UiAction::Reset => {
                        state.reset_current_phase();
                        state.persist();
                    }
                    UiAction::Skip => {
                        state.skip_phase();
                        state.persist();
                    }
                    UiAction::SetPhase { phase } => {
                        state.set_phase(PomodoroPhase::from_str(&phase));
                        state.persist();
                    }
                    UiAction::SetMode { mode } => {
                        state.mode = mode;
                        state.persist();
                    }
                    UiAction::SetDurations { focus, short_break, long_break } => {
                        state.focus_duration = focus.max(60);
                        state.short_break_duration = short_break.max(60);
                        state.long_break_duration = long_break.max(60);
                        state.remaining = state.duration_for_phase(&state.phase);
                        state.persist();
                    }
                    UiAction::SetBg { bg } => {
                        state.bg_theme = bg;
                        state.persist();
                    }
                    UiAction::SetSound { sound, enabled, volume } => {
                        state.ambient_sound = sound;
                        if let Some(en) = enabled {
                            state.sound_enabled = en;
                        }
                        if let Some(vol) = volume {
                            state.sound_volume = vol.min(100);
                        }
                        state.persist();
                    }
                }
                state.update_status_bar();
                emit_snapshot(&state, "ui:action");
            }
        }
    }
}

pub fn format_duration(seconds: u32) -> String {
    format!("{:02}:{:02}", seconds / 60, seconds % 60)
}

export!(PomodoroPlugin);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_format_duration() {
        assert_eq!(format_duration(1500), "25:00");
        assert_eq!(format_duration(5), "00:05");
        assert_eq!(format_duration(65), "01:05");
    }

    #[test]
    fn test_phase_transitions() {
        let mut state = PomodoroState::default();
        assert_eq!(state.phase, PomodoroPhase::Focus);
        state.skip_phase();
        assert_eq!(state.phase, PomodoroPhase::ShortBreak);
        assert_eq!(state.completed_pomodoros, 1);
        state.skip_phase();
        assert_eq!(state.phase, PomodoroPhase::Focus);
    }

    #[test]
    fn test_snapshot_serialization() {
        let state = PomodoroState::default();
        let snap = state.to_json_snapshot();
        assert_eq!(snap["remaining"], 1500);
        assert_eq!(snap["phase"], "focus");
    }
}