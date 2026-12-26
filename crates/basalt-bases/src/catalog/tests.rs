use super::*;
use crate::columns::ColumnKind::{Bool, Number, Other, Text};
use crate::mutator::TASK_INTERNAL_KEYS;

fn config() -> BaseConfig {
    BaseConfig::parse("views:\n  - name: V\n    type: table\n").expect("config")
}

fn discovered(pairs: &[(&str, ColumnKind)]) -> Vec<(String, ColumnKind)> {
    pairs
        .iter()
        .map(|(id, kind)| (id.to_string(), *kind))
        .collect()
}

#[test]
fn resolver_matrix() {
    let tasks = BaseSource::Tasks;
    let files = BaseSource::Files;
    assert_eq!(resolve_order(tasks, None), default_order(tasks));
    assert_eq!(resolve_order(files, None), vec!["file.name"]);
    let empty: Vec<String> = Vec::new();
    assert!(resolve_order(tasks, Some(&empty)).is_empty());
    let custom = vec!["status".to_string(), "file.name".to_string()];
    assert_eq!(resolve_order(tasks, Some(&custom)), custom);
    // Alias canonicalised in place, duplicates dropped keeping position.
    let aliased = vec![
        "text".to_string(),
        "status".to_string(),
        "description".to_string(),
    ];
    assert_eq!(
        resolve_order(tasks, Some(&aliased)),
        vec!["description".to_string(), "status".to_string()]
    );
    // On files, `text` is an ordinary frontmatter key and is kept.
    assert_eq!(
        resolve_order(files, Some(&vec!["text".to_string()])),
        vec!["text".to_string()]
    );
    // Stored `file` is the implicit file object and resolves to `file.file`.
    let file_alias = vec!["file".to_string(), "file.name".to_string()];
    assert_eq!(
        resolve_order(files, Some(&file_alias)),
        vec!["file.file".to_string(), "file.name".to_string()]
    );
    let file_canonical = vec!["file.name".to_string(), "file.file".to_string()];
    assert_eq!(resolve_order(files, Some(&file_canonical)), file_canonical);
}

#[test]
fn seed_fingerprint_matrix() {
    let tasks = BaseSource::Tasks;
    let files = BaseSource::Files;
    // Absent and empty seed.
    assert_eq!(seed_order(tasks, None), Some(default_order(tasks)));
    assert_eq!(seed_order(tasks, Some(&vec![])), Some(default_order(tasks)));
    // Identity-only fingerprints as the files default.
    let identity_only = vec!["file.name".to_string()];
    assert_eq!(
        seed_order(tasks, Some(&identity_only)),
        Some(default_order(tasks))
    );
    // Other source's default reseeds; own default is a no-op.
    assert_eq!(
        seed_order(files, Some(&default_order(tasks))),
        Some(default_order(files))
    );
    assert_eq!(seed_order(tasks, Some(&default_order(tasks))), None);
    assert_eq!(seed_order(files, Some(&identity_only)), None);
    // Hand-authored text spelling fingerprints as the tasks default.
    let text_default = vec![
        "text".to_string(),
        "status".to_string(),
        "due".to_string(),
        "priority".to_string(),
        "file.name".to_string(),
    ];
    assert_eq!(
        seed_order(files, Some(&text_default)),
        Some(default_order(files))
    );
    // Customised orders are never rewritten.
    let custom = vec!["file.name".to_string(), "updated".to_string()];
    assert_eq!(seed_order(tasks, Some(&custom)), None);
    assert_eq!(seed_order(files, Some(&custom)), None);
}

#[test]
fn tasks_catalog_is_unconditional_and_grouped() {
    let cfg = config();
    // No discovered properties at all: static task descriptors still exist.
    let catalog = build_catalog(&cfg, BaseSource::Tasks, &[], &HashSet::new(), &[]);
    let ids: Vec<&str> = catalog.iter().map(|d| d.id.as_str()).collect();
    assert_eq!(
        &ids[..5],
        &["description", "status", "due", "priority", "tags"]
    );
    let groups: Vec<PropertyGroup> = catalog.iter().map(|d| d.group).collect();
    // Task group first, File second, Advanced last.
    assert_eq!(groups[0], PropertyGroup::Task);
    let advanced_start = groups
        .iter()
        .position(|g| *g == PropertyGroup::Advanced)
        .expect("advanced");
    assert!(groups[..advanced_start]
        .iter()
        .all(|g| *g != PropertyGroup::Advanced));
    // Exactly one identity descriptor.
    let identities: Vec<&str> = catalog
        .iter()
        .filter(|d| d.identity)
        .map(|d| d.id.as_str())
        .collect();
    assert_eq!(identities, vec!["description"]);
    // `text` alias is never listed.
    assert!(!ids.contains(&"text"));
    // Done / Checked / Fully completed semantics are labelled honestly.
    let by_id = |id: &str| catalog.iter().find(|d| d.id == id).expect(id);
    assert_eq!(by_id("completed").label, "Done");
    assert_eq!(by_id("completed").group, PropertyGroup::Task);
    assert!(by_id("completed").editable);
    assert_eq!(by_id("checked").group, PropertyGroup::Advanced);
    assert_eq!(by_id("fullyCompleted").label, "Fully completed");
    assert!(!by_id("fullyCompleted").editable);
    // Every internal key is present, Advanced, read-only.
    for key in TASK_INTERNAL_KEYS {
        let descriptor = by_id(key);
        assert_eq!(descriptor.group, PropertyGroup::Advanced, "{key}");
        assert!(!descriptor.editable, "{key}");
    }
    // Every descriptor carries a label and an icon key.
    assert!(catalog
        .iter()
        .all(|d| !d.label.is_empty() && !d.icon.is_empty()));
}

#[test]
fn dynamic_merge_inline_and_collision_rules() {
    let cfg = config();
    let found = discovered(&[
        ("status", Text),
        ("Status", Text),
        ("area", Text),
        ("dependsOn", Other),
        ("customField", Text),
        ("tasks.total", Number),
    ]);
    let inline_keys: HashSet<String> = ["customfield".to_string(), "dependson".to_string()]
        .into_iter()
        .collect();
    let catalog = build_catalog(
        &cfg,
        BaseSource::Tasks,
        &found,
        &inline_keys,
        &["score".to_string()],
    );
    let by_id = |id: &str| catalog.iter().find(|d| d.id == id);
    // Frontmatter duplicate of a task id is suppressed (task wins).
    assert_eq!(
        catalog
            .iter()
            .filter(|d| d.id.eq_ignore_ascii_case("status"))
            .count(),
        1
    );
    assert_eq!(by_id("status").expect("status").group, PropertyGroup::Task);
    // dependsOn stays Advanced despite being an inline field key.
    let depends = by_id("dependsOn").expect("dependsOn");
    assert_eq!(depends.group, PropertyGroup::Advanced);
    assert!(!depends.editable);
    // Genuine inline field: Task group, editable, humanised label.
    let custom = by_id("customField").expect("customField");
    assert_eq!(custom.group, PropertyGroup::Task);
    assert_eq!(custom.origin, PropertyOrigin::InlineTask);
    assert!(custom.editable);
    assert_eq!(custom.label, "Custom field");
    // Genuine frontmatter: editable, Frontmatter group.
    let area = by_id("area").expect("area");
    assert_eq!(area.group, PropertyGroup::Frontmatter);
    assert!(area.editable);
    // Aggregates pinned in the File group.
    let total = by_id("tasks.total").expect("tasks.total");
    assert_eq!(total.group, PropertyGroup::File);
    assert!(!total.editable);
    // Formulas listed with their bare name as label.
    let formula = by_id("formula.score").expect("formula.score");
    assert_eq!(formula.group, PropertyGroup::Formula);
    assert_eq!(formula.label, "score");
}

#[test]
fn files_catalog_has_file_identity_only() {
    let cfg = config();
    let catalog = build_catalog(&cfg, BaseSource::Files, &[], &HashSet::new(), &[]);
    let identities: Vec<&str> = catalog
        .iter()
        .filter(|d| d.identity)
        .map(|d| d.id.as_str())
        .collect();
    assert_eq!(identities, vec!["file.name"]);
    assert!(catalog.iter().all(|d| d.group != PropertyGroup::Task));
    assert!(catalog.iter().all(|d| d.group != PropertyGroup::Advanced));
}

#[test]
fn files_catalog_keeps_internal_named_frontmatter_editable() {
    let cfg = config();
    let found = discovered(&[("id", Text), ("checked", Bool), ("path", Text)]);
    let catalog = build_catalog(&cfg, BaseSource::Files, &found, &HashSet::new(), &[]);
    for id in ["id", "checked", "path"] {
        let descriptor = catalog
            .iter()
            .find(|d| d.id == id)
            .unwrap_or_else(|| panic!("files catalog missing frontmatter {id}"));
        assert_eq!(descriptor.group, PropertyGroup::Frontmatter, "{id}");
        assert_eq!(descriptor.origin, PropertyOrigin::Frontmatter, "{id}");
        assert!(descriptor.editable, "{id}");
    }
}

#[test]
fn humanize_splits_separators_and_camel_case() {
    assert_eq!(humanize_property_id("dependsOn"), "Depends on");
    assert_eq!(humanize_property_id("created_at"), "Created at");
    assert_eq!(humanize_property_id("my-field"), "My field");
    assert_eq!(humanize_property_id("status"), "Status");
    assert_eq!(humanize_property_id("rating2"), "Rating2");
}

#[test]
fn files_inline_fields_are_editable_inline_origin_without_changing_presentation() {
    let cfg = config();
    let found = discovered(&[("inlineOnly", Text), ("rating", Number), ("front", Text)]);
    let inline_keys: HashSet<String> = ["inlineOnly", "rating"]
        .into_iter()
        .map(str::to_string)
        .collect();
    let catalog = build_catalog(&cfg, BaseSource::Files, &found, &inline_keys, &[]);
    let by_id = |id: &str| catalog.iter().find(|d| d.id == id).expect(id);

    let inline = by_id("inlineOnly");
    assert_eq!(inline.origin, PropertyOrigin::InlineField);
    assert!(inline.editable);
    assert_eq!(inline.group, PropertyGroup::Frontmatter);
    assert_eq!(inline.icon, "type");
    assert_eq!(inline.label, "Inline only");

    let rating = by_id("rating");
    assert_eq!(rating.origin, PropertyOrigin::InlineField);
    assert!(rating.editable);
    assert_eq!(rating.icon, "math");

    let front = by_id("front");
    assert_eq!(front.origin, PropertyOrigin::Frontmatter);
    assert!(front.editable);
}
