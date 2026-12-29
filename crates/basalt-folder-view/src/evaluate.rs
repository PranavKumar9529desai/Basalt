//! Immediate-folder collection and sorting for [`super::evaluate_folder_view`].

use std::borrow::Cow;
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::UNIX_EPOCH;

use basalt_vault::tree::natural_cmp;
use basalt_vault::Vault;

use super::{
    normalize_folder_path, FolderViewEntry, FolderViewEntryKind, FolderViewResult,
    FolderViewSortField, FolderViewState, SortDirection,
};

/// Folder card previews show at most this many files (immediate first, then
/// newest descendants).
const PREVIEW_LIMIT: usize = 3;

/// Lightweight file metadata used to rank preview candidates without
/// materializing a full [`FolderViewEntry`] for every descendant.
#[derive(Clone, Copy)]
struct FileCandidate<'a> {
    path: &'a str,
    kind: FolderViewEntryKind,
    modified_ms: Option<f64>,
    created_ms: Option<f64>,
}

impl<'a> FileCandidate<'a> {
    fn from_vault(vault: &Vault, path: &'a str, kind: FolderViewEntryKind) -> Self {
        let (modified_ms, created_ms) = timestamps_ms(vault, path);
        Self {
            path,
            kind,
            modified_ms,
            created_ms,
        }
    }
}

/// Fixed-size sorted top-K tracker (best first under the supplied comparator).
struct TopK<'a> {
    items: [Option<FileCandidate<'a>>; PREVIEW_LIMIT],
    len: usize,
}

impl Default for TopK<'_> {
    fn default() -> Self {
        Self {
            items: [None; PREVIEW_LIMIT],
            len: 0,
        }
    }
}

impl<'a> TopK<'a> {
    fn insert(
        &mut self,
        candidate: FileCandidate<'a>,
        compare: impl Fn(&FileCandidate<'a>, &FileCandidate<'a>) -> Ordering,
    ) {
        let mut pos = self.len;
        for (index, existing) in self.items.iter().take(self.len).enumerate() {
            if let Some(existing) = existing {
                if compare(&candidate, existing) == Ordering::Less {
                    pos = index;
                    break;
                }
            }
        }
        if pos >= PREVIEW_LIMIT {
            return;
        }
        let last = self.len.min(PREVIEW_LIMIT - 1);
        let mut index = last;
        while index > pos {
            self.items[index] = self.items[index - 1];
            index -= 1;
        }
        self.items[pos] = Some(candidate);
        if self.len < PREVIEW_LIMIT {
            self.len += 1;
        }
    }

    fn iter(&self) -> impl Iterator<Item = &FileCandidate<'a>> {
        self.items[..self.len].iter().filter_map(Option::as_ref)
    }
}

struct SortPlan<'b> {
    state: &'b FolderViewState,
    manual_positions: Option<HashMap<&'b str, usize>>,
}

impl<'b> SortPlan<'b> {
    fn new(state: &'b FolderViewState) -> Self {
        let manual_positions = (state.sort.field == FolderViewSortField::Manual).then(|| {
            let mut positions = HashMap::with_capacity(state.manual_order.len());
            for (index, key) in state.manual_order.iter().enumerate() {
                positions.entry(key.as_str()).or_insert(index);
            }
            positions
        });
        Self {
            state,
            manual_positions,
        }
    }
}

struct SubdirContents<'a, 'b> {
    files: TopK<'a>,
    file_count: u32,
    descendants: TopK<'a>,
    subdirs: HashSet<String>,
    modified_ms: Option<f64>,
    created_ms: Option<f64>,
    plan: SortPlan<'b>,
}

impl<'a, 'b> SubdirContents<'a, 'b> {
    fn new(state: &'b FolderViewState) -> Self {
        Self {
            files: TopK::default(),
            file_count: 0,
            descendants: TopK::default(),
            subdirs: HashSet::new(),
            modified_ms: None,
            created_ms: None,
            plan: SortPlan::new(state),
        }
    }
}

fn path_timestamps_ms(path: &Path) -> (Option<f64>, Option<f64>) {
    let Ok(meta) = std::fs::metadata(path) else {
        return (None, None);
    };
    let to_ms = |t: Result<std::time::SystemTime, _>| {
        t.ok()
            .and_then(|v| v.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs_f64() * 1000.0)
    };
    (to_ms(meta.modified()), to_ms(meta.created()))
}

fn is_hidden_segment(name: &str) -> bool {
    name.is_empty() || name.starts_with('.') || name == "node_modules"
}

fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn extension_of(path: &str) -> Option<String> {
    let name = file_name(path);
    let (_, ext) = name.rsplit_once('.')?;
    if ext.is_empty() || ext.len() == name.len() {
        return None;
    }
    Some(ext.to_lowercase())
}

fn extension_lower_cow(path: &str) -> Option<Cow<'_, str>> {
    let name = file_name(path);
    let (_, ext) = name.rsplit_once('.')?;
    if ext.is_empty() || ext.len() == name.len() {
        return None;
    }
    if ext.is_ascii() {
        if ext.bytes().any(|b| b.is_ascii_uppercase()) {
            Some(Cow::Owned(ext.to_ascii_lowercase()))
        } else {
            Some(Cow::Borrowed(ext))
        }
    } else {
        Some(Cow::Owned(ext.to_lowercase()))
    }
}

fn timestamps_ms(vault: &Vault, path: &str) -> (Option<f64>, Option<f64>) {
    // The vault stores epoch seconds; the wire contract is epoch ms.
    match vault.get_timestamps(path) {
        Some((mtime, ctime)) => (
            mtime.map(|v| v as f64 * 1000.0),
            ctime.map(|v| v as f64 * 1000.0),
        ),
        None => (None, None),
    }
}

fn display_name(path: &str, kind: FolderViewEntryKind) -> String {
    if kind == FolderViewEntryKind::Note && extension_of(path).as_deref() == Some("md") {
        if let Some(stem) = basalt_types::stem_of(path) {
            return stem.to_string();
        }
    }
    file_name(path).to_string()
}

fn display_name_ref(path: &str, kind: FolderViewEntryKind) -> &str {
    if kind == FolderViewEntryKind::Note && is_md_name(path) {
        if let Some(stem) = basalt_types::stem_of(path) {
            return stem;
        }
    }
    file_name(path)
}

fn is_md_name(path: &str) -> bool {
    let name = file_name(path);
    match name.rsplit_once('.') {
        Some((_, ext)) if !ext.is_empty() && ext.len() != name.len() => {
            ext.eq_ignore_ascii_case("md")
        }
        _ => false,
    }
}

fn make_file_entry(
    vault: &Vault,
    path: &str,
    kind: FolderViewEntryKind,
    size_bytes: Option<f64>,
) -> FolderViewEntry {
    let (modified_ms, created_ms) = timestamps_ms(vault, path);
    FolderViewEntry {
        path: path.to_string(),
        name: display_name(path, kind),
        is_folder: false,
        kind,
        extension: extension_of(path),
        modified_ms,
        created_ms,
        size_bytes,
        child_count: None,
        preview_children: None,
    }
}

fn rest_of<'a>(path: &'a str, prefix: &str) -> Option<&'a str> {
    if prefix.is_empty() {
        Some(path)
    } else {
        path.strip_prefix(prefix)
    }
}

/// Record a non-immediate file against its immediate subfolder; hidden
/// segments never count as preview files or children.
#[allow(clippy::too_many_arguments)]
fn record_subdir_entry<'a, 'b>(
    vault: &'a Vault,
    subdirs: &mut HashMap<String, SubdirContents<'a, 'b>>,
    path: &'a str,
    kind: FolderViewEntryKind,
    rest: &str,
    prefix: &str,
    subfolder_states: &'b HashMap<String, FolderViewState>,
    default_state: &'b FolderViewState,
) {
    let Some((dir_name, tail)) = rest.split_once('/') else {
        return;
    };
    if is_hidden_segment(dir_name) {
        return;
    }
    let owned_subdir;
    let subdir: &str = if prefix.is_empty() {
        dir_name
    } else {
        owned_subdir = format!("{prefix}{dir_name}");
        &owned_subdir
    };
    if !subdirs.contains_key(subdir) {
        let state = subfolder_states.get(subdir).unwrap_or(default_state);
        subdirs.insert(subdir.to_string(), SubdirContents::new(state));
    }
    let contents = subdirs
        .get_mut(subdir)
        .expect("subdir inserted immediately above");
    if tail.is_empty() {
        return;
    }
    if let Some((nested_dir, _)) = tail.split_once('/') {
        if !is_hidden_segment(nested_dir) && !contents.subdirs.contains(nested_dir) {
            contents.subdirs.insert(nested_dir.to_string());
        }
        if tail.split('/').any(is_hidden_segment) {
            return;
        }
        let candidate = FileCandidate::from_vault(vault, path, kind);
        contents.descendants.insert(candidate, compare_descendants);
        return;
    }
    if is_hidden_segment(tail) {
        return;
    }
    contents.file_count += 1;
    let candidate = FileCandidate::from_vault(vault, path, kind);
    let SubdirContents { files, plan, .. } = contents;
    files.insert(candidate, |a, b| compare_candidates(a, b, plan));
}

fn natural_name_cmp(a: &FolderViewEntry, b: &FolderViewEntry) -> Ordering {
    natural_cmp(&a.name, &b.name).then_with(|| natural_cmp(&a.path, &b.path))
}

fn natural_candidate_cmp(a: &FileCandidate<'_>, b: &FileCandidate<'_>) -> Ordering {
    natural_cmp(
        display_name_ref(a.path, a.kind),
        display_name_ref(b.path, b.kind),
    )
    .then_with(|| natural_cmp(a.path, b.path))
}

fn compare_optional_ms(a: Option<f64>, b: Option<f64>, asc: bool) -> Ordering {
    match (a, b) {
        (None, None) => Ordering::Equal,
        // Missing timestamps always sort last, in both directions.
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(x), Some(y)) => {
            let cmp = x.partial_cmp(&y).unwrap_or(Ordering::Equal);
            if asc {
                cmp
            } else {
                cmp.reverse()
            }
        }
    }
}

fn kind_rank(kind: FolderViewEntryKind) -> u8 {
    match kind {
        FolderViewEntryKind::Folder => 0,
        FolderViewEntryKind::Note => 1,
        FolderViewEntryKind::Asset => 2,
    }
}

fn compare_candidates(
    a: &FileCandidate<'_>,
    b: &FileCandidate<'_>,
    plan: &SortPlan<'_>,
) -> Ordering {
    let state = plan.state;
    if state.sort.field == FolderViewSortField::Manual {
        let positions = plan.manual_positions.as_ref();
        let left = positions.and_then(|map| map.get(a.path).copied());
        let right = positions.and_then(|map| map.get(b.path).copied());
        return match (left, right) {
            (Some(l), Some(r)) => l.cmp(&r),
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (None, None) => natural_candidate_cmp(a, b),
        };
    }
    let asc = state.sort.direction == SortDirection::Asc;
    let primary = match state.sort.field {
        FolderViewSortField::Name => {
            let cmp = natural_candidate_cmp(a, b);
            if asc {
                cmp
            } else {
                cmp.reverse()
            }
        }
        FolderViewSortField::Modified => compare_optional_ms(a.modified_ms, b.modified_ms, asc),
        FolderViewSortField::Created => compare_optional_ms(a.created_ms, b.created_ms, asc),
        FolderViewSortField::Kind => {
            let rank = kind_rank(a.kind).cmp(&kind_rank(b.kind));
            let a_ext = extension_lower_cow(a.path);
            let b_ext = extension_lower_cow(b.path);
            let ext = natural_cmp(
                a_ext.as_deref().unwrap_or(""),
                b_ext.as_deref().unwrap_or(""),
            );
            let cmp = rank.then(ext);
            if asc {
                cmp
            } else {
                cmp.reverse()
            }
        }
        FolderViewSortField::Manual => unreachable!("manual handled above"),
    };
    if primary != Ordering::Equal {
        return primary;
    }
    natural_candidate_cmp(a, b)
}

/// Descendant preview backfill: newest first (missing timestamps last), then
/// natural name order.
fn compare_descendants(a: &FileCandidate<'_>, b: &FileCandidate<'_>) -> Ordering {
    compare_optional_ms(a.modified_ms, b.modified_ms, false)
        .then_with(|| natural_candidate_cmp(a, b))
}

fn sort_entries(entries: &mut [FolderViewEntry], state: &FolderViewState) {
    if state.sort.field == FolderViewSortField::Manual {
        sort_manual(entries, state);
        return;
    }
    let asc = state.sort.direction == SortDirection::Asc;
    let folders_first = state.folders_first;
    entries.sort_by(|a, b| {
        if folders_first {
            // Folders partition before files regardless of direction,
            // matching folder-base evaluation for non-manual sorts.
            let folder_ord = b.is_folder.cmp(&a.is_folder);
            if folder_ord != Ordering::Equal {
                return folder_ord;
            }
        }
        let primary = match state.sort.field {
            FolderViewSortField::Name => {
                let cmp = natural_name_cmp(a, b);
                if asc {
                    cmp
                } else {
                    cmp.reverse()
                }
            }
            FolderViewSortField::Modified => compare_optional_ms(a.modified_ms, b.modified_ms, asc),
            FolderViewSortField::Created => compare_optional_ms(a.created_ms, b.created_ms, asc),
            FolderViewSortField::Kind => {
                let rank = kind_rank(a.kind).cmp(&kind_rank(b.kind));
                let ext = natural_cmp(
                    a.extension.as_deref().unwrap_or(""),
                    b.extension.as_deref().unwrap_or(""),
                );
                let cmp = rank.then(ext);
                if asc {
                    cmp
                } else {
                    cmp.reverse()
                }
            }
            FolderViewSortField::Manual => unreachable!("manual handled above"),
        };
        if primary != Ordering::Equal {
            return primary;
        }
        natural_name_cmp(a, b)
    });
}

/// Manual sort: tracked paths first in stored order, untracked appended in
/// natural name order. Like folder bases, manual order interleaves folders
/// and files — `folders_first` and direction do not apply to it.
fn sort_manual(entries: &mut [FolderViewEntry], state: &FolderViewState) {
    let mut positions: HashMap<&str, usize> = HashMap::with_capacity(state.manual_order.len());
    for (index, key) in state.manual_order.iter().enumerate() {
        positions.entry(key.as_str()).or_insert(index);
    }
    entries.sort_by(|a, b| {
        match (
            positions.get(a.path.as_str()),
            positions.get(b.path.as_str()),
        ) {
            (Some(l), Some(r)) => l.cmp(r),
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (None, None) => natural_name_cmp(a, b),
        }
    });
}

/// Collect immediate subfolders, notes, and assets inside `folder_path`
/// (never grandchildren), apply `search`, sort by `state`, and slice out
/// the `[offset, offset + count)` window.
///
/// When `vault_root` is provided, immediate subdirectories on disk are also
/// scanned so empty subfolders appear and subfolder entries carry filesystem
/// timestamps.
#[allow(clippy::too_many_arguments)]
pub fn evaluate_folder_view(
    vault: &Vault,
    vault_root: Option<&Path>,
    folder_path: &str,
    state: &FolderViewState,
    subfolder_states: &HashMap<String, FolderViewState>,
    search: Option<&str>,
    offset: usize,
    count: usize,
) -> FolderViewResult {
    let normalized = normalize_folder_path(folder_path);
    let prefix = if normalized.is_empty() {
        String::new()
    } else {
        format!("{normalized}/")
    };

    let default_state = FolderViewState::default();
    let mut immediate_files: Vec<FolderViewEntry> = Vec::new();
    let mut subdirs: HashMap<String, SubdirContents<'_, '_>> = HashMap::new();

    for (_id, path, _meta) in vault.notes() {
        let Some(rest) = rest_of(path, &prefix) else {
            continue;
        };
        if !rest.contains('/') {
            if is_hidden_segment(rest) {
                continue;
            }
            immediate_files.push(make_file_entry(
                vault,
                path,
                FolderViewEntryKind::Note,
                None,
            ));
        } else {
            record_subdir_entry(
                vault,
                &mut subdirs,
                path,
                FolderViewEntryKind::Note,
                rest,
                &prefix,
                subfolder_states,
                &default_state,
            );
        }
    }

    for asset in vault.asset_index.iter() {
        if vault.metadata(&asset.path).is_some() {
            continue;
        }
        let Some(rest) = rest_of(&asset.path, &prefix) else {
            continue;
        };
        let size = Some(asset.size_bytes as f64);
        if !rest.contains('/') {
            if is_hidden_segment(rest) {
                continue;
            }
            immediate_files.push(make_file_entry(
                vault,
                &asset.path,
                FolderViewEntryKind::Asset,
                size,
            ));
        } else {
            record_subdir_entry(
                vault,
                &mut subdirs,
                &asset.path,
                FolderViewEntryKind::Asset,
                rest,
                &prefix,
                subfolder_states,
                &default_state,
            );
        }
    }

    if let Some(root) = vault_root {
        let folder_abs = if normalized.is_empty() {
            root.to_path_buf()
        } else {
            root.join(&normalized)
        };
        if let Ok(dir_entries) = std::fs::read_dir(&folder_abs) {
            for entry in dir_entries.flatten() {
                if !entry.file_type().is_ok_and(|ft| ft.is_dir()) {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                if is_hidden_segment(&name) {
                    continue;
                }
                let subdir = if prefix.is_empty() {
                    name
                } else {
                    format!("{prefix}{name}")
                };
                let (modified_ms, created_ms) = path_timestamps_ms(&entry.path());
                let sub_state = subfolder_states.get(&subdir).unwrap_or(&default_state);
                let contents = subdirs
                    .entry(subdir)
                    .or_insert_with(|| SubdirContents::new(sub_state));
                contents.modified_ms = modified_ms;
                contents.created_ms = created_ms;
                if let Ok(sub_entries) = std::fs::read_dir(entry.path()) {
                    for sub_entry in sub_entries.flatten() {
                        if !sub_entry.file_type().is_ok_and(|ft| ft.is_dir()) {
                            continue;
                        }
                        let sub_name = sub_entry.file_name().to_string_lossy().to_string();
                        if !is_hidden_segment(&sub_name) {
                            contents.subdirs.insert(sub_name);
                        }
                    }
                }
            }
        }
    }

    let mut entries: Vec<FolderViewEntry> =
        Vec::with_capacity(immediate_files.len() + subdirs.len());
    for (subdir_path, contents) in subdirs {
        let child_count = contents.file_count + contents.subdirs.len() as u32;
        let mut preview_children: Vec<String> = Vec::with_capacity(PREVIEW_LIMIT);
        for candidate in contents.files.iter() {
            preview_children.push(candidate.path.to_string());
        }
        if preview_children.len() < PREVIEW_LIMIT {
            let needed = PREVIEW_LIMIT - preview_children.len();
            preview_children.extend(
                contents
                    .descendants
                    .iter()
                    .take(needed)
                    .map(|candidate| candidate.path.to_string()),
            );
        }
        entries.push(FolderViewEntry {
            name: file_name(&subdir_path).to_string(),
            path: subdir_path,
            is_folder: true,
            kind: FolderViewEntryKind::Folder,
            extension: None,
            modified_ms: contents.modified_ms,
            created_ms: contents.created_ms,
            size_bytes: None,
            child_count: Some(child_count),
            preview_children: Some(preview_children),
        });
    }
    entries.extend(immediate_files);

    if let Some(query) = search.map(str::trim).filter(|q| !q.is_empty()) {
        let needle = query.to_lowercase();
        entries.retain(|entry| entry.name.to_lowercase().contains(&needle));
    }

    sort_entries(&mut entries, state);

    let total_count = entries.len() as u32;
    let full = FolderViewResult {
        display_name: if normalized.is_empty() {
            "Vault".to_string()
        } else {
            normalized
                .rsplit('/')
                .next()
                .filter(|name| !name.is_empty())
                .unwrap_or("Vault")
                .to_string()
        },
        folder_path: normalized,
        state: state.clone(),
        items: entries,
        total_count,
        offset: 0,
        has_more: false,
    };
    slice_folder_view_window(&full, offset, count)
}

/// Slice the `[offset, offset + count)` window out of a fully evaluated
/// folder result (ADR-0140 §54): paging callers evaluate once and then
/// slice the cached list per page instead of re-evaluating the folder
/// (an O(vault) scan) for every page.
#[must_use]
pub fn slice_folder_view_window(
    full: &FolderViewResult,
    offset: usize,
    count: usize,
) -> FolderViewResult {
    let total_count = full.items.len();
    let start = offset.min(total_count);
    let end = offset.saturating_add(count).min(total_count).max(start);
    FolderViewResult {
        display_name: full.display_name.clone(),
        folder_path: full.folder_path.clone(),
        state: full.state.clone(),
        items: full.items[start..end].to_vec(),
        total_count: total_count as u32,
        offset: u32::try_from(offset).unwrap_or(u32::MAX),
        has_more: end < total_count,
    }
}
