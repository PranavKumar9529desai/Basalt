use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use basalt_search::SearchState;
use serde_json::{json, Value};

use crate::commands::route_invoke;
use crate::core::session::VaultSession;
use crate::get_state;

fn runtime() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("runtime")
}

fn seed_vault(root: &Path) {
    let state = get_state();
    let session = Arc::new(VaultSession::new(
        root.to_path_buf(),
        state.generation_token(),
    ));
    *state.session.write() = Some(session);
}

fn invoke(rt: &tokio::runtime::Runtime, cmd: &str, payload: Value) -> Result<Value, napi::Error> {
    rt.block_on(route_invoke(cmd, payload))
}

struct SessionReset(Option<Arc<crate::core::session::VaultSession>>);

impl SessionReset {
    fn new() -> Self {
        Self(get_state().session.read().clone())
    }
}

impl Drop for SessionReset {
    fn drop(&mut self) {
        *get_state().session.write() = self.0.clone();
    }
}

fn flush_index() {
    let session = get_state().session.read();
    let session = session.as_ref().expect("seeded session");
    session
        .search
        .write()
        .as_mut()
        .expect("search state")
        .flush_pending()
        .expect("commit pending index writes");
}

#[test]
fn task_commands_stay_inside_the_vault_and_refresh_derived_state() {
    let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let _reset = SessionReset::new();
    let rt = runtime();
    let vault = tempfile::tempdir().expect("vault dir");
    let outside = tempfile::tempdir().expect("outside dir");

    let inside = vault.path().join("task.md");
    let outside_file = outside.path().join("task.md");
    let toggle = vault.path().join("toggle.md");
    std::fs::write(&inside, "- [ ] inside\n").expect("write in-vault note");
    std::fs::write(&toggle, "- [ ] toggleunique\n").expect("write toggle note");
    std::fs::write(&outside_file, "- [ ] outside\n").expect("write outside note");
    seed_vault(vault.path());

    let outside_path = outside_file.to_string_lossy().into_owned();
    let err = invoke(
        &rt,
        "toggle_task",
        json!({ "path": outside_path, "line_number": 1 }),
    )
    .expect_err("toggle outside the vault must fail");
    assert!(err.to_string().contains("outside the vault"), "{err}");
    assert_eq!(
        std::fs::read_to_string(&outside_file).expect("read outside note"),
        "- [ ] outside\n",
        "outside file bytes must be unchanged"
    );

    let err = invoke(
        &rt,
        "get_task_line",
        json!({ "path": outside_path, "line_number": 1 }),
    )
    .expect_err("get_task_line outside the vault must fail");
    assert!(err.to_string().contains("outside the vault"), "{err}");

    let err = invoke(
        &rt,
        "update_task",
        json!({ "path": outside_path, "line_number": 1, "description": "escaped" }),
    )
    .expect_err("update_task outside the vault must fail");
    assert!(err.to_string().contains("outside the vault"), "{err}");
    assert_eq!(
        std::fs::read_to_string(&outside_file).expect("read outside note"),
        "- [ ] outside\n",
        "outside file bytes must be unchanged after all three commands"
    );

    let unsupported = vault.path().join("note.txt");
    std::fs::write(&unsupported, "- [ ] inside\n").expect("write unsupported file");
    let err = invoke(
        &rt,
        "toggle_task",
        json!({ "path": "note.txt", "line_number": 1 }),
    )
    .expect_err("unsupported extension must fail");
    assert!(err.to_string().contains("supported"), "{err}");

    let index = tempfile::tempdir().expect("index dir");
    let search = SearchState::open_fast(index.path(), vault.path(), vec!["task.md".to_string()])
        .expect("open search state");
    {
        let session = get_state().session.read();
        let session = session.as_ref().expect("seeded session");
        *session.search.write() = Some(search);
    }

    let primed = invoke(&rt, "open_note", json!({ "path": "task.md" })).expect("prime body cache");
    assert_eq!(primed.as_str(), Some("- [ ] inside\n"), "{primed}");

    let primed_toggle =
        invoke(&rt, "open_note", json!({ "path": "toggle.md" })).expect("prime toggle body cache");
    assert_eq!(
        primed_toggle.as_str(),
        Some("- [ ] toggleunique\n"),
        "{primed_toggle}"
    );

    let absolute = inside.to_string_lossy().into_owned();
    invoke(
        &rt,
        "update_task",
        json!({ "path": absolute, "line_number": 1, "description": "zephyrunique" }),
    )
    .expect("in-vault update");

    assert_eq!(
        std::fs::read_to_string(&inside).expect("read in-vault note"),
        "- [ ] zephyrunique",
        "in-vault file bytes must carry the new description"
    );

    let cached = invoke(&rt, "open_note", json!({ "path": "task.md" })).expect("cached body read");
    assert_eq!(cached.as_str(), Some("- [ ] zephyrunique"), "{cached}");

    let line = invoke(
        &rt,
        "get_task_line",
        json!({ "path": "task.md", "line_number": 1 }),
    )
    .expect("follow-up task line read");
    assert_eq!(line["description"], json!("zephyrunique"), "{line}");

    flush_index();

    let deadline = Instant::now() + Duration::from_secs(5);
    let hits = loop {
        let hits = invoke(
            &rt,
            "search_content",
            json!({ "query": "zephyrunique", "limit": 10 }),
        )
        .expect("follow-up search");
        if hits["totalHits"] == 1 || Instant::now() >= deadline {
            break hits;
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    assert_eq!(hits["totalHits"], json!(1), "{hits}");
    assert_eq!(hits["files"][0]["path"], json!("task.md"), "{hits}");

    let toggled = invoke(
        &rt,
        "toggle_task",
        json!({ "path": "toggle.md", "line_number": 1, "status_sequence": ["done"] }),
    )
    .expect("in-vault toggle");
    assert_eq!(toggled.as_str(), Some("done"), "{toggled}");

    assert_eq!(
        std::fs::read_to_string(&toggle).expect("read toggled note"),
        "- [x] toggleunique",
        "in-vault toggle must move the task line from unchecked to checked"
    );

    let cached_toggle = invoke(&rt, "open_note", json!({ "path": "toggle.md" }))
        .expect("cached body read after toggle");
    assert_eq!(
        cached_toggle.as_str(),
        Some("- [x] toggleunique"),
        "{cached_toggle}"
    );

    flush_index();
    let deadline = Instant::now() + Duration::from_secs(5);
    let toggled_hits = loop {
        let hits = invoke(
            &rt,
            "search_content",
            json!({ "query": "toggleunique", "limit": 10 }),
        )
        .expect("search after toggle");
        if hits["totalHits"] == 1 || Instant::now() >= deadline {
            break hits;
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    assert_eq!(toggled_hits["totalHits"], json!(1), "{toggled_hits}");
    assert_eq!(
        toggled_hits["files"][0]["path"],
        json!("toggle.md"),
        "{toggled_hits}"
    );
}

#[test]
fn update_task_refuses_stale_expected_line_and_preserves_signifiers() {
    let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let _reset = SessionReset::new();
    let rt = runtime();
    let vault = tempfile::tempdir().expect("vault dir");
    let file = vault.path().join("guard.md");
    let original = "- [ ] Ship 🆔ship-1 ⛔a-1 #ops\n";
    std::fs::write(&file, original).expect("write guard note");
    seed_vault(vault.path());

    let err = invoke(
        &rt,
        "update_task",
        json!({
            "path": "guard.md",
            "line_number": 1,
            "expected_line": "- [ ] Something else",
            "description": "Ship v2",
        }),
    )
    .expect_err("stale expected_line must refuse the update");
    assert!(err.to_string().contains("changed on disk"), "{err}");
    assert_eq!(
        std::fs::read_to_string(&file).expect("read guard note"),
        original,
        "refused update must leave file bytes untouched"
    );

    let err = invoke(
        &rt,
        "toggle_task",
        json!({
            "path": "guard.md",
            "line_number": 1,
            "expected_line": "- [ ] Something else",
        }),
    )
    .expect_err("stale expected_line must refuse the toggle");
    assert!(err.to_string().contains("changed on disk"), "{err}");
    assert_eq!(
        std::fs::read_to_string(&file).expect("read guard note"),
        original,
        "refused toggle must leave file bytes untouched"
    );

    invoke(
        &rt,
        "update_task",
        json!({
            "path": "guard.md",
            "line_number": 1,
            "expected_line": "- [ ] Ship 🆔ship-1 ⛔a-1 #ops",
            "description": "Ship v2",
        }),
    )
    .expect("matching expected_line must allow the update");

    assert_eq!(
        std::fs::read_to_string(&file).expect("read guard note"),
        "- [ ] Ship v2 🆔ship-1 ⛔a-1 #ops",
        "update must rewrite the line in place, preserving id/depends-on/tags"
    );

    let stray: Vec<String> = std::fs::read_dir(vault.path())
        .expect("list vault dir")
        .filter_map(|entry| entry.ok().map(|e| e.file_name().to_string_lossy().into_owned()))
        .collect();
    assert_eq!(
        stray,
        vec!["guard.md".to_string()],
        "atomic write left stray files"
    );
}
