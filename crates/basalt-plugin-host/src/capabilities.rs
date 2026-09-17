//! Capability enforcement (ADR-054): grants declared in manifest.json seed a
//! per-plugin set; WIT calls check their required capability before the host
//! function runs.

use crate::types::{CapabilitySet, PluginError, PluginId, Result};

/// Required capability per WIT interface, from ADR-054 §7 table:
///
/// | interface | functions | gated by |
/// |---|---|---|
/// | vault write ops | write-note, create-note, delete-note, rename-note | `vault:write` |
/// | editor | register-extension | `editor:cm6` |
/// | ui | register-* | `ui:register` |
/// | net | http-request | `net:http` |
/// | storage | get/set/delete/keys | `storage:kv` |
/// | search | query | `search:query` |
pub const CAP_VAULT_WRITE: &str = "vault:write";
pub const CAP_EDITOR_CM6: &str = "editor:cm6";
pub const CAP_UI_REGISTER: &str = "ui:register";
pub const CAP_NET_HTTP: &str = "net:http";
pub const CAP_STORAGE_KV: &str = "storage:kv";
pub const CAP_SEARCH_QUERY: &str = "search:query";

/// Returns Ok when `plugin` has granted `cap`, else a Capability error the
/// caller surfaces as a WIT `result::Err`.
pub fn require(plugin_id: &PluginId, caps: &CapabilitySet, cap: &str) -> Result<()> {
    if caps.contains(cap) {
        Ok(())
    } else {
        Err(PluginError::Capability {
            id: plugin_id.clone(),
            capability: cap.to_string(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn granted_cap_passes() {
        let mut caps = HashSet::new();
        caps.insert("storage:kv".to_string());
        assert!(require(&"p".into(), &caps, CAP_STORAGE_KV).is_ok());
    }

    #[test]
    fn missing_cap_errors() {
        let caps = HashSet::new();
        let err = require(&"p".into(), &caps, CAP_VAULT_WRITE).unwrap_err();
        match err {
            PluginError::Capability { id, capability } => {
                assert_eq!(id, "p");
                assert_eq!(capability, "vault:write");
            }
            other => panic!("expected Capability, got {other:?}"),
        }
    }
}
