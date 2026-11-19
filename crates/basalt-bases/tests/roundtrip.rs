use basalt_bases::BaseConfig;
use serde_yaml_ng::Value;

const CANONICAL: &str = include_str!("fixtures/canonical.base");
const UNDOCUMENTED: &str = include_str!("fixtures/with-undocumented.base");

fn value(source: &str) -> Value {
    serde_yaml_ng::from_str(source).expect("serialized YAML must parse")
}

fn get<'a>(mapping: &'a Value, key: &str) -> &'a Value {
    &mapping[Value::String(key.to_string())]
}

fn as_str(value: &Value) -> &str {
    value.as_str().expect("string value")
}

fn as_sequence(value: &Value) -> Vec<&str> {
    value
        .as_sequence()
        .expect("sequence value")
        .iter()
        .map(as_str)
        .collect()
}

#[test]
fn canonical_fixture_reaches_a_fixed_point_after_one_write() {
    let once = BaseConfig::parse(CANONICAL)
        .expect("parse")
        .to_yaml()
        .expect("serialize");
    let twice = BaseConfig::parse(&once)
        .expect("reparse")
        .to_yaml()
        .expect("reserialize");
    assert_eq!(once, twice);
}

#[test]
fn canonical_fixture_de_canonicalizes_only_note_properties() {
    let once = BaseConfig::parse(CANONICAL)
        .expect("parse")
        .to_yaml()
        .expect("serialize");
    let doc = value(&once);
    let views = get(&doc, "views").as_sequence().expect("views");
    let view = &views[0];

    assert_eq!(as_str(get(get(view, "groupBy"), "property")), "age");
    assert_eq!(
        as_sequence(get(view, "order")),
        [
            "file.name",
            "file.ext",
            "age",
            "formula.ppu",
            "formula.formatted_price"
        ]
    );
    let summaries = get(view, "summaries").as_mapping().expect("view summaries");
    assert!(summaries.contains_key(&Value::String("formula.ppu".into())));

    // Base-level summary keys are written as authored.
    let base_summaries = get(&doc, "summaries").as_mapping().expect("base summaries");
    assert!(base_summaries.contains_key(&Value::String("customAverage".into())));

    // Namespaced property ids and expression sources survive unchanged.
    let properties = get(&doc, "properties").as_mapping().expect("properties");
    assert!(properties.contains_key(&Value::String("formula.formatted_price".into())));
    assert!(properties.contains_key(&Value::String("file.ext".into())));
    assert!(once.contains("price.toFixed(2) + \" dollars\""));
}

#[test]
fn undocumented_fixture_preserves_unknown_keys_and_reaches_fixed_point() {
    let once = BaseConfig::parse(UNDOCUMENTED)
        .expect("parse")
        .to_yaml()
        .expect("serialize");
    let twice = BaseConfig::parse(&once)
        .expect("reparse")
        .to_yaml()
        .expect("reserialize");
    assert_eq!(once, twice, "format must stabilize after one write");

    let doc = value(&once);
    // Unknown top-level keys are written first.
    let first_key = doc
        .as_mapping()
        .expect("document")
        .keys()
        .next()
        .and_then(Value::as_str)
        .expect("first key");
    assert_eq!(first_key, "someFutureKey");

    let views = get(&doc, "views").as_sequence().expect("views");
    let table = &views[0];
    let sort = get(table, "sort").as_sequence().expect("sort");
    assert_eq!(as_str(get(&sort[0], "property")), "file.mtime");
    assert_eq!(as_str(get(&sort[0], "direction")), "DESC");
    assert!(get(table, "rowHeight").as_u64() == Some(37));
    let column_size = get(table, "columnSize").as_mapping().expect("columnSize");
    assert_eq!(
        get(&Value::Mapping(column_size.clone()), "file.name").as_u64(),
        Some(240)
    );

    let cards = &views[1];
    assert_eq!(as_str(get(cards, "imageFit")), "cover");
    assert_eq!(get(cards, "cardSize").as_u64(), Some(260));
    assert_eq!(as_str(get(cards, "image")), "[[cover.jpg]]");

    let kanban = &views[2];
    assert_eq!(
        as_sequence(get(kanban, "groupOrder")),
        ["Planned", "In progress", "Done"]
    );

    assert_eq!(as_str(get(&doc, "newItemFolder")), "Projects/Inbox");
    assert_eq!(as_str(get(&doc, "newItemTemplate")), "Templates/project.md");

    // `note.status` de-canonicalizes, but the unknown property hint survives.
    let properties = get(&doc, "properties").as_mapping().expect("properties");
    let status = Value::Mapping(properties.clone());
    assert!(!properties.contains_key(&Value::String("note.status".into())));
    assert!(properties.contains_key(&Value::String("status".into())));
    let status_entry = get(&status, "status");
    assert_eq!(as_str(get(status_entry, "unknownHint")), "keep me");
}

#[test]
fn legacy_display_migrates_into_properties_without_a_display_key() {
    let source = "display:\n  status: State\nviews:\n  - name: Table\n    type: table\n";
    let once = BaseConfig::parse(source)
        .expect("parse")
        .to_yaml()
        .expect("serialize");
    let doc = value(&once);
    assert!(!doc
        .as_mapping()
        .expect("doc")
        .contains_key(&Value::String("display".into())));
    let properties = get(&doc, "properties").as_mapping().expect("properties");
    let status = Value::Mapping(properties.clone());
    assert_eq!(as_str(get(get(&status, "status"), "displayName")), "State");
}
