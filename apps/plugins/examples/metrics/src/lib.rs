//! Event-driven word count & reading-time metrics — showcase reactive plugin.
//!
//! A purely observer plugin: no commands, no `vault:write`. It subscribes to
//! `vault:modify` and `tick:second`, turns modified notes into a live
//! status-bar line (word count, estimated reading time at 200 WPM), and emits
//! a `basalt.metrics:milestone` event every 500 words. The missing
//! `vault:write` capability is probed at init to demonstrate that the host's
//! CapabilityGranter rejects any rogue write call.

use basalt_plugin_sdk::generate_plugin;

generate_plugin!();

use exports::basalt::plugin::plugin::Guest;
use basalt::plugin::{events, logging, ui, vault};

use std::sync::atomic::{AtomicU32, Ordering};

/// Reading speed used for estimated reading time (words per minute).
const WPM: u32 = 200;
/// Words written between milestone notices.
const MILESTONE_WORDS: u32 = 500;

/// Total words seen across all modified notes since this plugin loaded.
static TOTAL_WORDS: AtomicU32 = AtomicU32::new(0);
/// Next milestone to announce once the running total crosses it.
static NEXT_MILESTONE: AtomicU32 = AtomicU32::new(0);

struct Metrics;

impl Guest for Metrics {
    fn init() {
        logging::log_info("metrics plugin initialized");
        ui::add_status_bar("0 words | 0 min read", "Word count & reading time (basalt.metrics)");

        let _ = events::on("vault:modify");
        let _ = events::on("tick:second");

        probe_capability_boundary();
    }

    fn deinit() {}

    fn handle_command(_command_id: String) {
        logging::log_warn("metrics plugin registers no commands");
    }

    fn handle_event(name: String, payload: String) {
        match name.as_str() {
            "vault:modify" => on_vault_modify(payload.as_str()),
            "tick:second" => refresh_status_bar(),
            other => logging::log_warn(&format!("unexpected event: {other}")),
        }
    }
}

fn on_vault_modify(payload: &str) {
    let payload = payload.trim();
    if payload.is_empty() {
        return;
    }
    let path = if payload.starts_with('{') {
        payload
            .split("\"path\":")
            .nth(1)
            .and_then(|p| p.trim().strip_prefix('"'))
            .and_then(|p| p.split('"').next())
            .unwrap_or(payload)
    } else {
        payload
    };
    match vault::read_note(path) {
        Ok(text) => {
            let words = word_count(&text);
            let total = TOTAL_WORDS.fetch_add(words, Ordering::Relaxed) + words;
            update_status_bar(total);
            announce_milestone(total);
            logging::log_info(&format!("{path}: {words} words, {total} total"));
        }
        Err(e) => logging::log_warn(&format!("read-note failed for {path}: {e}")),
    }
}

fn refresh_status_bar() {
    update_status_bar(TOTAL_WORDS.load(Ordering::Relaxed));
}

fn update_status_bar(total: u32) {
    let minutes = (total + WPM - 1) / WPM;
    ui::add_status_bar(
        &format!("{total} words | {minutes} min read"),
        "Word count & reading time (basalt.metrics)",
    );
}

fn announce_milestone(total: u32) {
    let next = {
        let n = NEXT_MILESTONE.load(Ordering::Relaxed);
        if n == 0 { MILESTONE_WORDS } else { n }
    };
    if total >= next {
        let _ = events::emit("basalt.metrics:milestone", &next.to_string());
        ui::show_notice(&format!("{next} words written - keep going!"), Some(3000));
        NEXT_MILESTONE.store(next + MILESTONE_WORDS, Ordering::Relaxed);
    }
}

/// Read-only capability boundary demo: `vault:write` is NOT declared, so the
/// host's CapabilityGranter must reject this call. Log the outcome either way.
fn probe_capability_boundary() {
    match vault::write_note(".basalt/plugins/basalt.metrics/probe.md", "should be rejected") {
        Ok(()) => logging::log_error("capability boundary VIOLATED: write-note succeeded"),
        Err(e) => logging::log_info(&format!("write-note rejected as expected: {e}")),
    }
}

/// Count words by whitespace splits.
fn word_count(text: &str) -> u32 {
    text.split_whitespace().count() as u32
}

export!(Metrics);