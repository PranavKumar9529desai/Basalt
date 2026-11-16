//! Vault change journal (ADR-107).
//!
//! `Vault` records which derived-data families each mutation invalidates. The
//! host drains the journal once per dispatch batch and emits one
//! `vault://data-changed` event, so derived views re-derive from the owner
//! instead of each keeping its own refresh rule.

use serde::Serialize;

/// Closed set of vault-derived read groups. A view belongs to exactly one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DataFamily {
    Tree,
    Tags,
    Links,
    Assets,
}

impl DataFamily {
    pub const ALL: [DataFamily; 4] = [
        DataFamily::Tree,
        DataFamily::Tags,
        DataFamily::Links,
        DataFamily::Assets,
    ];
}

/// Bitset of [`DataFamily`] values; empty means "nothing to invalidate".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct FamilyMask(u8);

impl FamilyMask {
    pub const TREE: FamilyMask = FamilyMask(1);
    pub const TAGS: FamilyMask = FamilyMask(2);
    pub const LINKS: FamilyMask = FamilyMask(4);
    pub const ASSETS: FamilyMask = FamilyMask(8);

    pub fn is_empty(self) -> bool {
        self.0 == 0
    }

    pub fn families(self) -> impl Iterator<Item = DataFamily> {
        DataFamily::ALL
            .into_iter()
            .filter(move |family| self.contains(bit(*family)))
    }

    fn contains(self, other: FamilyMask) -> bool {
        self.0 & other.0 != 0
    }
}

impl std::ops::BitOr for FamilyMask {
    type Output = FamilyMask;

    fn bitor(self, other: Self) -> Self {
        FamilyMask(self.0 | other.0)
    }
}

impl std::ops::BitOrAssign for FamilyMask {
    fn bitor_assign(&mut self, other: Self) {
        self.0 |= other.0;
    }
}

fn bit(family: DataFamily) -> FamilyMask {
    match family {
        DataFamily::Tree => FamilyMask::TREE,
        DataFamily::Tags => FamilyMask::TAGS,
        DataFamily::Links => FamilyMask::LINKS,
        DataFamily::Assets => FamilyMask::ASSETS,
    }
}

/// Paths carried with an event. Capped so a bulk import cannot clone a whole
/// vault path list into the event payload.
const MAX_PATHS: usize = 128;

/// Accumulated invalidation for one dispatch batch.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ChangeBatch {
    pub families: FamilyMask,
    pub paths: Vec<String>,
}

/// Per-vault journal. Disabled by default so tests, benches, and pure crates
/// that build a `Vault` pay nothing; a live session enables it.
#[derive(Debug, Clone, Default)]
pub struct ChangeJournal {
    enabled: bool,
    families: FamilyMask,
    paths: Vec<String>,
}

impl ChangeJournal {
    pub fn enable(&mut self) {
        self.enabled = true;
    }

    pub fn disable(&mut self) {
        self.enabled = false;
        self.families = FamilyMask::default();
        self.paths.clear();
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled
    }

    pub fn record(&mut self, families: FamilyMask, path: &str) {
        if !self.enabled {
            return;
        }
        self.families |= families;
        if !path.is_empty() && self.paths.len() < MAX_PATHS && !self.paths.iter().any(|p| p == path)
        {
            self.paths.push(path.to_string());
        }
    }

    /// Take the accumulated batch, leaving the journal empty.
    pub fn take(&mut self) -> Option<ChangeBatch> {
        if self.families.is_empty() {
            self.paths.clear();
            return None;
        }
        Some(ChangeBatch {
            families: std::mem::take(&mut self.families),
            paths: std::mem::take(&mut self.paths),
        })
    }
}
