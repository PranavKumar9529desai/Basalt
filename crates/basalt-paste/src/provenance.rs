//! Where a paste's HTML came from. Vendor-specific rule sets ([`crate::vendor`])
//! key off this.

/// The vendor whose clipboard format produced a paste.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Provenance {
    pub vendor: String,
}

/// Identify the producing vendor from the paste HTML.
///
/// Stub: no vendor rules exist yet, so nothing is ever provenanced.
pub fn detect(_html: &str) -> Option<Provenance> {
    None
}
