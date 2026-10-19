use std::collections::HashSet;

use basalt_parser::query::SourceFilter;
use basalt_types::{
    inline_str_to_typed, CompactString, FrontmatterDecodeError, FrontmatterPool, InlineFields,
    TypedValue, BLOB_VERSION, TAG_CHECKBOX, TAG_DATE, TAG_DATETIME, TAG_LINK, TAG_LIST, TAG_NULL,
    TAG_NUMBER, TAG_TEXT,
};
use basalt_vault::Vault;

#[derive(Clone)]
pub struct PageRow {
    pub path: String,
    pub tags: Vec<String>,
    pub links: Vec<String>,
    pub frontmatter: Vec<(String, TypedValue)>,
}

impl PageRow {
    #[inline]
    pub fn name(&self) -> &str {
        self.path
            .rsplit('/')
            .next()
            .unwrap_or(&self.path)
            .trim_end_matches(".md")
    }

    #[inline]
    pub fn folder(&self) -> &str {
        self.path.rfind('/').map(|i| &self.path[..i]).unwrap_or("")
    }
}

struct Cursor<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> Cursor<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], FrontmatterDecodeError> {
        let end = self
            .pos
            .checked_add(n)
            .ok_or(FrontmatterDecodeError::Truncated)?;
        let bytes = self
            .bytes
            .get(self.pos..end)
            .ok_or(FrontmatterDecodeError::Truncated)?;
        self.pos = end;
        Ok(bytes)
    }

    fn skip(&mut self, n: usize) -> Result<(), FrontmatterDecodeError> {
        let end = self
            .pos
            .checked_add(n)
            .ok_or(FrontmatterDecodeError::Truncated)?;
        if end > self.bytes.len() {
            return Err(FrontmatterDecodeError::Truncated);
        }
        self.pos = end;
        Ok(())
    }

    fn u8(&mut self) -> Result<u8, FrontmatterDecodeError> {
        Ok(self.take(1)?[0])
    }

    fn u32(&mut self) -> Result<u32, FrontmatterDecodeError> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }

    fn string_ref<'p>(
        &mut self,
        pool: &'p FrontmatterPool,
    ) -> Result<&'p str, FrontmatterDecodeError> {
        let id = self.u32()?;
        pool.get_str(id)
            .ok_or(FrontmatterDecodeError::IdOutOfBounds {
                id,
                pool_len: pool.len() as u32,
            })
    }

    fn string(&mut self, pool: &FrontmatterPool) -> Result<String, FrontmatterDecodeError> {
        self.string_ref(pool).map(str::to_owned)
    }

    fn value(&mut self, pool: &FrontmatterPool) -> Result<TypedValue, FrontmatterDecodeError> {
        Ok(match self.u8()? {
            TAG_NULL => TypedValue::Null,
            TAG_TEXT => TypedValue::Text {
                value: self.string(pool)?,
            },
            TAG_NUMBER => TypedValue::Number {
                value: f64::from_le_bytes(self.take(8)?.try_into().unwrap()),
            },
            TAG_DATE => TypedValue::Date {
                value: self.string(pool)?,
            },
            TAG_DATETIME => TypedValue::DateTime {
                value: self.string(pool)?,
            },
            TAG_CHECKBOX => match self.u8()? {
                0 => TypedValue::Checkbox { value: false },
                1 => TypedValue::Checkbox { value: true },
                b => return Err(FrontmatterDecodeError::InvalidTag(b)),
            },
            TAG_LINK => TypedValue::Link {
                name: self.string(pool)?,
                path: self.string(pool)?,
            },
            TAG_LIST => {
                let count = self.u32()? as usize;
                let mut items =
                    Vec::with_capacity(count.min(self.bytes.len().saturating_sub(self.pos)));
                for _ in 0..count {
                    items.push(self.value(pool)?);
                }
                TypedValue::List { items }
            }
            tag => return Err(FrontmatterDecodeError::InvalidTag(tag)),
        })
    }

    fn skip_value(&mut self) -> Result<(), FrontmatterDecodeError> {
        match self.u8()? {
            TAG_NULL => Ok(()),
            TAG_TEXT | TAG_DATE | TAG_DATETIME => self.skip(4),
            TAG_NUMBER | TAG_LINK => self.skip(8),
            TAG_CHECKBOX => match self.u8()? {
                0 | 1 => Ok(()),
                b => Err(FrontmatterDecodeError::InvalidTag(b)),
            },
            TAG_LIST => {
                let count = self.u32()? as usize;
                for _ in 0..count {
                    self.skip_value()?;
                }
                Ok(())
            }
            tag => Err(FrontmatterDecodeError::InvalidTag(tag)),
        }
    }
}

fn decode_projected_frontmatter(
    bytes: &[u8],
    pool: &FrontmatterPool,
    projected: Option<&HashSet<String>>,
) -> Result<Vec<(String, TypedValue)>, FrontmatterDecodeError> {
    let mut c = Cursor { bytes, pos: 0 };
    let version = c.u8()?;
    if version != BLOB_VERSION {
        return Err(FrontmatterDecodeError::VersionMismatch(version));
    }
    let count = c.u32()? as usize;
    let capacity = match projected {
        Some(set) => set.len().min(count),
        None => count.min(bytes.len().saturating_sub(c.pos) / 5),
    };
    let mut pairs = Vec::with_capacity(capacity);
    for _ in 0..count {
        let key = c.string_ref(pool)?;
        if let Some(set) = projected {
            if let Some(target) = set.get(key) {
                let val = c.value(pool)?;
                pairs.push((target.clone(), val));
            } else {
                c.skip_value()?;
            }
        } else {
            let val = c.value(pool)?;
            pairs.push((key.to_string(), val));
        }
    }
    if c.pos != bytes.len() {
        return Err(FrontmatterDecodeError::Truncated);
    }
    Ok(pairs)
}

/// Extract only requested frontmatter keys from encoded bytes using the vault's
/// string pool, avoiding decoding or allocating unreferenced properties.
pub fn extract_projected_frontmatter(
    blob: &[u8],
    pool: &FrontmatterPool,
    projected: Option<&HashSet<String>>,
) -> Vec<(String, TypedValue)> {
    if blob.is_empty() {
        return Vec::new();
    }
    if let Some(set) = projected {
        if set.is_empty() {
            return Vec::new();
        }
    }
    decode_projected_frontmatter(blob, pool, projected).unwrap_or_default()
}

/// Canonical Dataview lookup key: lowercase with whitespace runs collapsed to `-`.
pub fn canonical_inline_key(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut prev_dash = false;
    for c in raw.trim().chars() {
        if c.is_whitespace() {
            if !prev_dash && !out.is_empty() {
                out.push('-');
                prev_dash = true;
            }
        } else {
            for lc in c.to_lowercase() {
                out.push(lc);
            }
            prev_dash = c == '-';
        }
    }
    out
}

fn push_inline_entry(
    frontmatter_vals: &mut Vec<(String, TypedValue)>,
    fm_len: usize,
    key: &str,
    tv: TypedValue,
) {
    if frontmatter_vals[..fm_len]
        .iter()
        .any(|(k, _)| k == key || canonical_inline_key(k) == key)
    {
        return;
    }
    if let Some((_, existing)) = frontmatter_vals[fm_len..]
        .iter_mut()
        .find(|(k, _)| k == key)
    {
        match existing {
            TypedValue::List { items } => items.push(tv),
            other => {
                let prev = std::mem::replace(other, TypedValue::Null);
                *other = TypedValue::List {
                    items: vec![prev, tv],
                };
            }
        }
    } else {
        frontmatter_vals.push((key.to_string(), tv));
    }
}

/// Merge inline fields into `frontmatter_vals`. Frontmatter keys win on exact
/// collision; multiple inline fields sharing a key collapse into `TypedValue::List`.
pub fn merge_inline_fields(
    frontmatter_vals: &mut Vec<(String, TypedValue)>,
    inline_fields: &InlineFields,
    projected: Option<&HashSet<String>>,
) {
    if let Some(set) = projected {
        if set.is_empty() {
            return;
        }
    }
    let fm_len = frontmatter_vals.len();
    for (raw_key, raw_val) in inline_fields {
        let canon = canonical_inline_key(raw_key);
        let want_raw = projected.is_none_or(|set| set.contains(raw_key.as_str()));
        let want_canon =
            canon != *raw_key && projected.is_none_or(|set| set.contains(canon.as_str()));
        if !want_raw && !want_canon {
            continue;
        }
        let tv = inline_str_to_typed(raw_val);
        if want_raw {
            push_inline_entry(frontmatter_vals, fm_len, raw_key, tv.clone());
        }
        if want_canon {
            push_inline_entry(frontmatter_vals, fm_len, &canon, tv);
        }
    }
}

/// Matches a vault-relative folder against a pattern, including subfolders.
pub fn folder_matches(cur_folder: &str, pattern: &str) -> bool {
    let pat = pattern.trim_matches('/');
    let cur = cur_folder.trim_matches('/');
    if pat.is_empty() {
        return true;
    }
    if cur.eq_ignore_ascii_case(pat) {
        return true;
    }
    // Subtree: cur starts with pat/
    if cur.len() > pat.len()
        && cur[pat.len()..].starts_with('/')
        && cur[..pat.len()].eq_ignore_ascii_case(pat)
    {
        return true;
    }
    false
}

/// Build `PageRow`s with predicate push-down and column projection.
/// Only notes matching `source` (if given) have rows materialized.
/// Frontmatter, tags, and links are only cloned/extracted if requested.
pub fn build_page_rows_projected(
    vault: &Vault,
    source: Option<&SourceFilter>,
    projected_frontmatter: Option<&HashSet<String>>,
    needs_tags: bool,
    needs_links: bool,
) -> Vec<PageRow> {
    let capacity = if source.is_none() {
        vault.note_count()
    } else {
        64
    };
    let mut pages = Vec::with_capacity(capacity);
    for (_node_id, path_str, meta) in vault.notes() {
        let rel_path = path_str;
        let folder_str = rel_path.rfind('/').map(|i| &rel_path[..i]).unwrap_or("");

        // Predicate push-down: evaluate FROM filter before constructing row or parsing frontmatter
        if let Some(src) = source {
            if !matches_source_raw(folder_str, &meta.tags, &meta.links, src) {
                continue;
            }
        }

        let mut frontmatter_vals = if let Some(fm) = &meta.frontmatter {
            extract_projected_frontmatter(
                fm.as_slice(),
                vault.frontmatter_pool(),
                projected_frontmatter,
            )
        } else {
            Vec::new()
        };
        if !meta.inline_fields.is_empty() {
            merge_inline_fields(
                &mut frontmatter_vals,
                &meta.inline_fields,
                projected_frontmatter,
            );
        }

        pages.push(PageRow {
            path: rel_path.to_string(),
            tags: if needs_tags {
                basalt_types::to_string_vec(&meta.tags)
            } else {
                Vec::new()
            },
            links: if needs_links {
                basalt_types::to_string_vec(&meta.links)
            } else {
                Vec::new()
            },
            frontmatter: frontmatter_vals,
        });
    }
    pages
}

/// Check if raw note metadata matches a `SourceFilter` without constructing a `PageRow`.
pub fn matches_source_raw(
    folder: &str,
    tags: &[CompactString],
    links: &[CompactString],
    source: &SourceFilter,
) -> bool {
    match source {
        SourceFilter::Tag(tag) => {
            let p = tag.strip_prefix('#').unwrap_or(tag);
            tags.iter().any(|t| {
                let t_clean = t.strip_prefix('#').unwrap_or(t);
                t_clean == p || (t_clean.starts_with(p) && t_clean[p.len()..].starts_with('/'))
            })
        }
        SourceFilter::Folder(pattern) => folder_matches(folder, pattern),
        SourceFilter::Link(target) => {
            let clean_target = target.trim_matches(&['[', ']'][..]);
            links
                .iter()
                .any(|l| l.trim_matches(&['[', ']'][..]) == clean_target)
        }
        SourceFilter::And(a, b) => {
            matches_source_raw(folder, tags, links, a) && matches_source_raw(folder, tags, links, b)
        }
        SourceFilter::Or(a, b) => {
            matches_source_raw(folder, tags, links, a) || matches_source_raw(folder, tags, links, b)
        }
        SourceFilter::Not(a) => !matches_source_raw(folder, tags, links, a),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::encode_typed_pairs;

    #[test]
    fn test_extract_projected_frontmatter_full() {
        let mut pool = FrontmatterPool::new();
        let pairs = vec![
            (
                "title".to_string(),
                TypedValue::Text {
                    value: "Hello".to_string(),
                },
            ),
            ("count".to_string(), TypedValue::Number { value: 42.0 }),
            (
                "published".to_string(),
                TypedValue::Checkbox { value: true },
            ),
            (
                "date".to_string(),
                TypedValue::Date {
                    value: "2026-10-19".to_string(),
                },
            ),
            (
                "datetime".to_string(),
                TypedValue::DateTime {
                    value: "2026-10-19T10:00:00".to_string(),
                },
            ),
            (
                "link".to_string(),
                TypedValue::Link {
                    name: "target".to_string(),
                    path: "notes/target.md".to_string(),
                },
            ),
            ("empty".to_string(), TypedValue::Null),
            (
                "tags".to_string(),
                TypedValue::List {
                    items: vec![
                        TypedValue::Text {
                            value: "rust".to_string(),
                        },
                        TypedValue::Text {
                            value: "code".to_string(),
                        },
                    ],
                },
            ),
        ];
        let blob = encode_typed_pairs(&pairs, &mut pool);

        let decoded = extract_projected_frontmatter(blob.as_slice(), &pool, None);
        assert_eq!(decoded, pairs);
    }

    #[test]
    fn test_extract_projected_frontmatter_projection() {
        let mut pool = FrontmatterPool::new();
        let pairs = vec![
            (
                "title".to_string(),
                TypedValue::Text {
                    value: "Hello".to_string(),
                },
            ),
            ("count".to_string(), TypedValue::Number { value: 42.0 }),
            (
                "tags".to_string(),
                TypedValue::List {
                    items: vec![
                        TypedValue::Text {
                            value: "rust".to_string(),
                        },
                        TypedValue::Text {
                            value: "code".to_string(),
                        },
                    ],
                },
            ),
        ];
        let blob = encode_typed_pairs(&pairs, &mut pool);

        let mut projected = HashSet::new();
        projected.insert("count".to_string());
        projected.insert("tags".to_string());

        let decoded = extract_projected_frontmatter(blob.as_slice(), &pool, Some(&projected));
        assert_eq!(decoded.len(), 2);
        assert_eq!(decoded[0], pairs[1]);
        assert_eq!(decoded[1], pairs[2]);
    }

    #[test]
    fn test_extract_projected_frontmatter_empty_projection() {
        let mut pool = FrontmatterPool::new();
        let pairs = vec![(
            "title".to_string(),
            TypedValue::Text {
                value: "Hello".to_string(),
            },
        )];
        let blob = encode_typed_pairs(&pairs, &mut pool);

        let projected = HashSet::new();
        let decoded = extract_projected_frontmatter(blob.as_slice(), &pool, Some(&projected));
        assert!(decoded.is_empty());
    }

    #[test]
    fn test_extract_projected_nested_lists() {
        let mut pool = FrontmatterPool::new();
        let nested_list = TypedValue::List {
            items: vec![
                TypedValue::List {
                    items: vec![
                        TypedValue::Number { value: 1.0 },
                        TypedValue::Number { value: 2.0 },
                    ],
                },
                TypedValue::List {
                    items: vec![
                        TypedValue::Text {
                            value: "a".to_string(),
                        },
                        TypedValue::Text {
                            value: "b".to_string(),
                        },
                    ],
                },
            ],
        };
        let pairs = vec![
            ("nested".to_string(), nested_list.clone()),
            (
                "status".to_string(),
                TypedValue::Text {
                    value: "ok".to_string(),
                },
            ),
        ];
        let blob = encode_typed_pairs(&pairs, &mut pool);

        // Test decoding nested list
        let mut proj_nested = HashSet::new();
        proj_nested.insert("nested".to_string());
        let decoded = extract_projected_frontmatter(blob.as_slice(), &pool, Some(&proj_nested));
        assert_eq!(decoded.len(), 1);
        assert_eq!(decoded[0], ("nested".to_string(), nested_list));

        // Test skipping nested list
        let mut proj_status = HashSet::new();
        proj_status.insert("status".to_string());
        let decoded = extract_projected_frontmatter(blob.as_slice(), &pool, Some(&proj_status));
        assert_eq!(decoded.len(), 1);
        assert_eq!(
            decoded[0],
            (
                "status".to_string(),
                TypedValue::Text {
                    value: "ok".to_string()
                }
            )
        );
    }

    #[test]
    fn test_extract_projected_malformed_blob_no_panic() {
        let pool = FrontmatterPool::new();

        assert!(extract_projected_frontmatter(&[], &pool, None).is_empty());
        assert!(extract_projected_frontmatter(&[1], &pool, None).is_empty());
        assert!(extract_projected_frontmatter(&[99, 0, 0, 0, 0], &pool, None).is_empty());
        assert!(extract_projected_frontmatter(&[1, 5, 0, 0, 0], &pool, None).is_empty());
        assert!(
            extract_projected_frontmatter(&[1, 1, 0, 0, 0, 0, 0, 0, 0, 255], &pool, None)
                .is_empty()
        );

        let mut projected = HashSet::new();
        projected.insert("title".to_string());
        assert!(extract_projected_frontmatter(&[], &pool, Some(&projected)).is_empty());
        assert!(extract_projected_frontmatter(&[1, 1, 0], &pool, Some(&projected)).is_empty());
        assert!(extract_projected_frontmatter(
            &[1, 1, 0, 0, 0, 99, 99, 0, 0, 1, 99, 99, 0, 0],
            &pool,
            Some(&projected)
        )
        .is_empty());
    }
}
