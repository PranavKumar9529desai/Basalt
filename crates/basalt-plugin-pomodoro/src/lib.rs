//! Pomodoro timer — first-party showcase plugin (Phase 0).
//!
//! Proves the full authoring surface end-to-end:
//!   - commands (start/stop/reset via `ui::register-command`)
//!   - settings (duration, sound on/off via `storage`)
//!   - events (timer tick notifications via `events::emit`)
//!   - UI affordances (status bar, notices)
//!
//! The host registers commands/settings from this plugin's registrations and
//! routes `handle-command` back here (T6 finding). State lives in storage so
//! a restart resumes the timer.

use basalt_plugin_sdk::generate_plugin;

generate_plugin!();

// Generated locally by generate_plugin!: exports under `exports::`, imports
// under `basalt::plugin::*` (package basalt:plugin, interface plugin).
use exports::basalt::plugin::plugin::Guest;
use basalt::plugin::{events, logging, storage, ui};
/// Timer state, persisted to storage between sessions.
struct Pomodoro {
    /// Remaining seconds in the current pomodoro.
    remaining: u32,
    /// Total seconds per pomodoro (from settings, default 25 min).
    duration: u32,
    /// Whether the timer is currently running.
    running: bool,
}

impl Pomodoro {
    fn load() -> Self {
        let duration = storage::get("duration")
            .and_then(|v| v.parse::<u32>().ok())
            .unwrap_or(25 * 60);
        let remaining = storage::get("remaining")
            .and_then(|v| v.parse::<u32>().ok())
            .unwrap_or(duration);
        let running = storage::get("running").map(|v| v == "1").unwrap_or(false);
        Self {
            remaining,
            duration,
            running,
        }
    }

    fn persist(&self) {
        storage::set("duration", &self.duration.to_string());
        storage::set("remaining", &self.remaining.to_string());
        storage::set("running", if self.running { "1" } else { "0" });
    }

    fn start(&mut self) {
        self.running = true;
        self.persist();
        ui::show_notice("Pomodoro started", Some(2000));
    }

    fn stop(&mut self) {
        self.running = false;
        self.persist();
        ui::show_notice("Pomodoro stopped", Some(2000));
    }

    fn reset(&mut self) {
        self.remaining = self.duration;
        self.running = false;
        self.persist();
    }
}

impl Guest for Pomodoro {
    fn init() {
        // Register commands (host routes execution back via handle-command).
        ui::register_command("pomodoro:start", "Start pomodoro");
        ui::register_command("pomodoro:stop", "Stop pomodoro");
        ui::register_command("pomodoro:reset", "Reset pomodoro");

        // Status bar shows current state; the host updates it on events.
        ui::add_status_bar("🍅 idle", "Pomodoro timer");

        // Subscribe to the 1-second tick emitted by the host's task scheduler.
        let _ = events::on("tick:second");
    }

    fn deinit() {
        // State is persisted on every mutation; nothing to clean up.
    }

    fn handle_command(command_id: String) {
        let mut timer = Pomodoro::load();
        match command_id.as_str() {
            "pomodoro:start" => timer.start(),
            "pomodoro:stop" => timer.stop(),
            "pomodoro:reset" => timer.reset(),
            _ => logging::log_warn(&format!("unknown command: {command_id}")),
        }
    }

    fn handle_event(name: String, payload: String) {
        if name == "tick:second" && payload == "pomodoro" {
            let mut timer = Pomodoro::load();
            if timer.running {
                if timer.remaining == 1 {
                    timer.remaining = timer.duration;
                    timer.running = false;
                    timer.persist();
                    ui::show_notice("🍅 Pomodoro complete — take a break!", Some(5000));
                    let _ = events::emit("pomodoro:complete", "{}");
                } else {
                    timer.remaining -= 1;
                    timer.persist();
                }
                ui::add_status_bar(
                    &format!("🍅 {}", format_duration(timer.remaining)),
                    "Pomodoro timer",
                );
            }
        }
    }
}

/// mm:ss formatting for the status bar.
fn format_duration(seconds: u32) -> String {
    format!("{:02}:{:02}", seconds / 60, seconds % 60)
}

export!(Pomodoro);