//! Calendar — month-view event CRUD over vault `.ics` files (ADR-057).
//!
//! Custom main-pane leaf (`leaf-type "calendar"`, extension `.ics`) backed by
//! one RFC 5545 file per calendar. The guest owns the ICS engine and the
//! mutation logic; the host owns the month-grid renderer
//! (`shared/CalendarLeafHost`) because guest WASM cannot execute in the webview.
//!
//! Contract with the renderer:
//!   - snapshot channel: `basalt.calendar:leaf:calendar`
//!     (`<plugin-id>:leaf:<leaf-type>`, the channel `PluginLeafHost` listens on)
//!   - webview→guest: `basalt.calendar:ui:mutate` (CRUD ops) and
//!     `basalt.calendar:ui:request` (re-emit current snapshot, e.g. after mount)
//!
//! `storage:kv` holds only `calendar.last-open-path` (which `.ics` the leaf
//! shows); event data lives in the vault file — the single source of truth.
//! Floating local times, no timezone math; RRULE renders at DTSTART only.

mod ics;

use basalt_plugin_sdk::generate_plugin;

generate_plugin!();

use basalt::plugin::{events, logging, storage, ui, vault};
use exports::basalt::plugin::plugin::Guest;
use serde::{Deserialize, Serialize};

/// Leaf-type id — generic `calendar` so backend `leaf_kind` and the registry
/// agree exactly (mirrors the `tldraw` precedent; core stays free of plugin ids).
const LEAF_TYPE: &str = "calendar";
const LEAF_NAME: &str = "Calendar";
const LEAF_ICON: &str = "calendar-month";

/// Plugin id prefix (must match the manifest `id` for host namespacing).
const PLUGIN_ID: &str = "basalt.calendar";

const MUTATE_EVENT: &str = "basalt.calendar:ui:mutate";
const REQUEST_EVENT: &str = "basalt.calendar:ui:request";
const LAST_OPEN_KEY: &str = "calendar.last-open-path";
const DEFAULT_CALENDAR: &str = "Calendars/Personal.ics";
/// First line of this note is the pending new-calendar name (clipper pattern).
const NEW_CALENDAR_DRAFT: &str = "Calendars/_new.txt";

/// The host-container channel for this leaf.
fn leaf_channel() -> String {
    format!("{PLUGIN_ID}:leaf:{LEAF_TYPE}")
}

#[derive(Debug, Clone, Serialize)]
struct Snapshot<'a> {
    path: &'a str,
    calendars: Vec<String>,
    events: Vec<ics::CalendarEvent>,
}

#[derive(Debug, Clone, Deserialize)]
struct MutatePayload {
    op: String,
    #[serde(default)]
    path: Option<String>,
    #[serde(default)]
    uid: Option<String>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    start: Option<String>,
    #[serde(default)]
    end: Option<String>,
    #[serde(default)]
    all_day: Option<bool>,
    #[serde(default)]
    description: Option<String>,
}

fn current_path() -> String {
    storage::get(LAST_OPEN_KEY)
        .filter(|p| !p.is_empty())
        .unwrap_or_else(|| DEFAULT_CALENDAR.to_string())
}

fn list_calendars() -> Vec<String> {
    let mut out: Vec<String> = vault::list_notes(Some("Calendars"))
        .into_iter()
        .filter(|p| p.ends_with(".ics") || p.ends_with(".ICS"))
        .collect();
    for probe in [current_path(), DEFAULT_CALENDAR.to_string()] {
        if vault::path_exists(&probe) && !out.contains(&probe) {
            out.push(probe);
        }
    }
    out.sort();
    out
}

fn skeleton(name: &str) -> String {
    format!(
        "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Basalt//Calendar//EN\r\nX-WR-CALNAME:{name}\r\nEND:VCALENDAR\r\n"
    )
}

fn calendar_name(path: &str) -> &str {
    let file = path.rsplit('/').next().unwrap_or(path);
    file.get(..file.len().saturating_sub(4))
        .filter(|_| file.len() >= 4 && file[file.len() - 4..].eq_ignore_ascii_case(".ics"))
        .unwrap_or(path)
}

/// Snapshot for `path`. Pure over `(path, calendars, raw)` so the unit tests
/// exercise it without host imports.
fn snapshot_for<'a>(path: &'a str, calendars: Vec<String>, raw: &'a str) -> Snapshot<'a> {
    Snapshot {
        path,
        calendars,
        events: ics::parse(raw),
    }
}

fn emit_snapshot(reason: &str) {
    let path = current_path();
    let calendars = list_calendars();
    let raw = vault::read_note(&path).unwrap_or_default();
    let payload =
        serde_json::to_string(&snapshot_for(&path, calendars, &raw)).unwrap_or_default();
    match events::emit(&leaf_channel(), &payload) {
        Ok(()) => logging::log_info(&format!("calendar snapshot ({reason}): {payload}")),
        Err(e) => logging::log_warn(&format!("calendar snapshot rejected ({reason}): {e}")),
    }
}

fn ensure_calendar(path: &str) {
    if vault::path_exists(path) {
        return;
    }
    if let Err(e) = vault::create_note(path, &skeleton(calendar_name(path))) {
        logging::log_warn(&format!("calendar create failed for {path}: {e}"));
    }
}

fn apply_mutate(payload: &str) {
    let req: MutatePayload = match serde_json::from_str(payload) {
        Ok(req) => req,
        Err(e) => {
            logging::log_warn(&format!("calendar mutate malformed: {e}"));
            return;
        }
    };
    match req.op.as_str() {
        "switch" => {
            match req.path.filter(|p| !p.is_empty()) {
                Some(path) => {
                    ensure_calendar(&path);
                    storage::set(LAST_OPEN_KEY, &path);
                    emit_snapshot("switch");
                }
                None => logging::log_warn("calendar switch missing path"),
            }
        }
        "create" => {
            let (title, start) = match (req.title, req.start) {
                (Some(t), Some(s)) => (t, s),
                _ => {
                    logging::log_warn("calendar create missing title/start");
                    return;
                }
            };
            let path = req.path.unwrap_or_else(current_path);
            ensure_calendar(&path);
            let raw = vault::read_note(&path).unwrap_or_default();
            let uid = format!("{}@basalt", uid_nonce());
            let event = ics::CalendarEvent {
                uid,
                title,
                start,
                end: req.end,
                all_day: req.all_day.unwrap_or(false),
                description: req.description.unwrap_or_default(),
                raw_lines: Vec::new(),
            };
            match ics::apply_create(&raw, &event) {
                Ok(next) => {
                    persist_and_emit(&path, &next, "create");
                }
                Err(e) => logging::log_warn(&format!("calendar create failed: {e}")),
            }
        }
        "move" => {
            let (uid, start) = match (req.uid.clone(), req.start.clone()) {
                (Some(u), Some(s)) => (u, s),
                _ => {
                    logging::log_warn("calendar move missing uid/start");
                    return;
                }
            };
            let end = req.end.clone();
            mutate_event(&req, uid, start, "move", move |e, start| {
                e.start = start;
                if let Some(end) = end.clone() {
                    e.end = Some(end);
                }
            });
        }
        "edit" => {
            let (uid, title, start) = match (req.uid.clone(), req.title.clone(), req.start.clone())
            {
                (Some(u), Some(t), Some(s)) => (u, t, s),
                _ => {
                    logging::log_warn("calendar edit missing uid/title/start");
                    return;
                }
            };
            let end = req.end.clone();
            let all_day = req.all_day;
            let description = req.description.clone();
            mutate_event(&req, uid, start, "edit", move |e, start| {
                e.title = title.clone();
                e.start = start;
                e.end = end.clone();
                e.all_day = all_day.unwrap_or(e.all_day);
                e.description = description.clone().unwrap_or_default();
            });
        }
        "delete" => {
            let uid = match req.uid {
                Some(u) => u,
                None => {
                    logging::log_warn("calendar delete missing uid");
                    return;
                }
            };
            let path = req.path.unwrap_or_else(current_path);
            let raw = vault::read_note(&path).unwrap_or_default();
            persist_and_emit(&path, &ics::apply_delete(&raw, &uid), "delete");
        }
        _ => logging::log_warn(&format!("calendar unknown mutate op: {}", req.op)),
    }
}

fn mutate_event(
    req: &MutatePayload,
    uid: String,
    start: String,
    reason: &str,
    f: impl Fn(&mut ics::CalendarEvent, String),
) {
    let path = req.path.clone().unwrap_or_else(current_path);
    let raw = vault::read_note(&path).unwrap_or_default();
    let mut events = ics::parse(&raw);
    match events.iter_mut().find(|e| e.uid == uid) {
        Some(event) => f(event, start),
        None => {
            logging::log_warn(&format!("calendar {reason} unknown uid: {uid}"));
            return;
        }
    }
    persist_and_emit(&path, &ics::serialize(&events, &raw), reason);
}

fn persist_and_emit(path: &str, content: &str, reason: &str) {
    if let Err(e) = vault::write_note(path, content) {
        logging::log_warn(&format!("calendar write failed for {path}: {e}"));
        return;
    }
    emit_snapshot(reason);
}
/// UID nonce from the WASI wall clock (wasmtime grants clock access; the WIT
/// world has no clock import but `std::time` rides WASI clocks directly).
/// Falls back to a storage-folded counter on clock failure.
fn uid_nonce() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(d) => d.as_nanos().to_string(),
        Err(_) => format!("noclock-{}", storage::keys().len()),
    }
}

impl Guest for Calendar {
    fn init() {
        logging::log_info("Calendar initialized");
        ui::register_leaf(LEAF_TYPE, LEAF_NAME, &[".ics".to_string()], LEAF_ICON);
        ui::register_command_with_icon("basalt.calendar:open", "Open Calendar", "IconCalendarMonth");
        ui::register_command_with_icon("basalt.calendar:new-calendar", "New Calendar", "IconCalendarPlus");
        let _ = events::on(MUTATE_EVENT);
        let _ = events::on(REQUEST_EVENT);
        emit_snapshot("boot");
    }

    fn deinit() {
        logging::log_info("Calendar unloaded");
    }

    fn handle_command(command_id: String) {
        match command_id.as_str() {
            "basalt.calendar:open" => {
                ensure_calendar(DEFAULT_CALENDAR);
                if storage::get(LAST_OPEN_KEY).is_none() {
                    storage::set(LAST_OPEN_KEY, DEFAULT_CALENDAR);
                }
                emit_snapshot("open");
                if let Err(e) = ui::open_leaf(LEAF_TYPE) {
                    logging::log_error(&format!("open calendar failed: {e}"));
                }
            }
            // New-calendar input rides a vault note, not `ui::prompt`: the
            // prompt WIT call blocks the guest thread and traps under the
            // epoch kill-switch when the webview is slow to answer.
            "basalt.calendar:new-calendar" => {
                let name = vault::read_note(NEW_CALENDAR_DRAFT)
                    .unwrap_or_default()
                    .lines()
                    .next()
                    .unwrap_or("")
                    .trim()
                    .to_string();
                if name.is_empty() {
                    logging::log_info(
                        "new calendar: write a name on the first line of Calendars/_new.txt first",
                    );
                    return;
                }
                let path = format!("Calendars/{name}.ics");
                ensure_calendar(&path);
                storage::set(LAST_OPEN_KEY, &path);
                let _ = vault::delete_note(NEW_CALENDAR_DRAFT);
                emit_snapshot("new-calendar");
            }
            _ => logging::log_warn(&format!("unknown command: {command_id}")),
        }
    }

    fn handle_event(name: String, payload: String) {
        if name == MUTATE_EVENT {
            apply_mutate(&payload);
        } else if name == REQUEST_EVENT {
            emit_snapshot("request");
        } else {
            logging::log_warn(&format!("unexpected event: {name}"));
        }
    }
}

struct Calendar;

export!(Calendar);

#[cfg(test)]
mod tests {
    use super::*;

    const FIXTURE: &str = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:a@x\r\nDTSTART:20260926T100000\r\nSUMMARY:Team sync\r\nDESCRIPTION:Roadmap\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

    #[test]
    fn leaf_channel_follows_host_namespacing_and_leaf_type() {
        assert_eq!(leaf_channel(), "basalt.calendar:leaf:calendar");
    }

    #[test]
    fn snapshot_carries_path_calendars_and_events() {
        let snap = snapshot_for(
            "Calendars/Personal.ics",
            vec!["Calendars/Personal.ics".to_string()],
            FIXTURE,
        );
        let json = serde_json::to_value(&snap).unwrap();
        assert_eq!(json["path"], "Calendars/Personal.ics");
        assert_eq!(json["events"][0]["title"], "Team sync");
        assert_eq!(json["events"][0]["allDay"], false);
    }

    #[test]
    fn malformed_mutate_payload_is_rejected() {
        assert!(serde_json::from_str::<MutatePayload>("not json").is_err());
    }
}
