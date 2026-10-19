use serde::{Deserialize, Serialize};

use crate::leaf_kind::LeafKind;
use crate::task::TaskData;
use crate::{InlineFields, StringList, ThinVec};

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Span {
    pub start: usize,
    pub end: usize,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct FileMetadata {
    /// Parsed frontmatter. Boxed: `serde_yaml_ng::Value` is 72 B (the largest
    /// field in this struct) and most notes carry no frontmatter, so the
    /// indirection is free and the struct shrinks by 64 B per note.
    /// `Box` is transparent in bincode and JSON, so the redb cache is unaffected.
    #[serde(default, with = "frontmatter_serde")]
    pub frontmatter: Option<Box<serde_yaml_ng::Value>>,
    pub tags: StringList,
    pub links: StringList,
    /// Embed targets (`![[image.png]]`). Separate from `links` (`[[Note]]`)
    /// so consumers can distinguish a note reference from a media embed.
    pub embeds: StringList,
    /// Property names declared as `aliases:` in frontmatter (Obsidian alternate
    /// note names). Extracted from the parsed YAML so the app can surface them.
    pub aliases: StringList,
    #[serde(default)]
    pub inline_fields: InlineFields,

    /// Tasks extracted from markdown checkbox lines during the same scan pass.
    /// `#[serde(default)]` keeps old bincode caches (written before this
    /// field existed) deserializable.
    #[serde(default)]
    pub tasks: ThinVec<TaskData>,

    /// Leaf kind (markdown/drawing/canvas/kanban) — materialized at index
    /// time by `basalt-vault::classify_leaf` (ADR-044). `None` for notes
    /// whose classification has not been computed yet (old caches, or a file
    /// created after indexing) — consumers fall back to backend resolution.
    #[serde(default)]
    pub leaf_kind: Option<LeafKind>,
}

impl FileMetadata {
    pub fn new() -> Self {
        Self::default()
    }
}

mod frontmatter_serde {
    use serde::{Deserialize, Deserializer, Serializer};
    use serde_yaml_ng::Value as Yaml;

    /// YAML → JSON, stringifying any non-string mapping key along the way.
    ///
    /// Why: frontmatter can contain template placeholders such as
    /// `date: {{date}}`, which YAML parses as a FLOW MAPPING — i.e. a mapping
    /// whose key is itself a mapping. `serde_json::to_string` rejects
    /// non-string map keys (`SerializeError("key must be a string")`), which
    /// previously aborted every bincode cache save (orphaned `.tmp`, no final
    /// file, permanent cold boot). Stringifying keys is lossless — the key's
    /// JSON text IS the key — and the format of ordinary string-keyed
    /// frontmatter is byte-identical to the old encoding.
    fn yaml_to_json(v: &Yaml) -> serde_json::Value {
        match v {
            Yaml::Null => serde_json::Value::Null,
            Yaml::Bool(b) => serde_json::Value::Bool(*b),
            Yaml::Number(n) => {
                if let Some(i) = n.as_i64() {
                    serde_json::Value::Number(i.into())
                } else if let Some(u) = n.as_u64() {
                    serde_json::Value::Number(u.into())
                } else {
                    match serde_json::Number::from_f64(n.as_f64().unwrap_or(0.0)) {
                        Some(j) => serde_json::Value::Number(j),
                        // Non-finite (.nan / .inf) — JSON has no literal.
                        None => serde_json::Value::String(n.to_string()),
                    }
                }
            }
            Yaml::String(s) => serde_json::Value::String(s.clone()),
            Yaml::Sequence(seq) => serde_json::Value::Array(seq.iter().map(yaml_to_json).collect()),
            Yaml::Mapping(map) => {
                let mut obj = serde_json::Map::new();
                for (k, val) in map {
                    let key = match k {
                        Yaml::String(s) => s.clone(),
                        other => yaml_to_json(other).to_string(),
                    };
                    obj.insert(key, yaml_to_json(val));
                }
                serde_json::Value::Object(obj)
            }
            Yaml::Tagged(t) => yaml_to_json(&t.value),
        }
    }

    fn json_to_yaml(v: &serde_json::Value) -> Yaml {
        match v {
            serde_json::Value::Null => Yaml::Null,
            serde_json::Value::Bool(b) => Yaml::Bool(*b),
            serde_json::Value::Number(n) => n
                .as_i64()
                .map(Yaml::from)
                .or_else(|| n.as_u64().map(Yaml::from))
                .unwrap_or_else(|| Yaml::from(n.as_f64().unwrap_or(0.0))),
            serde_json::Value::String(s) => Yaml::String(s.clone()),
            serde_json::Value::Array(a) => Yaml::Sequence(a.iter().map(json_to_yaml).collect()),
            serde_json::Value::Object(o) => {
                let mut m = serde_yaml_ng::Mapping::new();
                for (k, val) in o {
                    m.insert(Yaml::String(k.clone()), json_to_yaml(val));
                }
                Yaml::Mapping(m)
            }
        }
    }

    pub fn serialize<S>(val: &Option<Box<Yaml>>, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        match val {
            Some(v) => {
                let json =
                    serde_json::to_string(&yaml_to_json(v)).map_err(serde::ser::Error::custom)?;
                serializer.serialize_some(&json)
            }
            None => serializer.serialize_none(),
        }
    }

    pub fn deserialize<'de, D>(deserializer: D) -> Result<Option<Box<Yaml>>, D::Error>
    where
        D: Deserializer<'de>,
    {
        let opt: Option<String> = Option::deserialize(deserializer)?;
        match opt {
            Some(json) => {
                let val: serde_json::Value =
                    serde_json::from_str(&json).map_err(serde::de::Error::custom)?;
                Ok(Some(Box::new(json_to_yaml(&val))))
            }
            None => Ok(None),
        }
    }
}

#[cfg(test)]
mod layout_tests {
    use super::FileMetadata;

    /// Every note in the vault holds one of these in memory, so the byte
    /// count is a product decision (ADR-079), not an implementation detail:
    /// 80 B × 25k notes ≈ 2 MB. If a new field pushes this up, decide
    /// deliberately whether it belongs here or behind a `Box`.
    #[test]
    fn file_metadata_stays_80_bytes() {
        assert_eq!(std::mem::size_of::<FileMetadata>(), 80);
    }
}
