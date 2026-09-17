//! Plugin discovery: scan plugin directory, parse manifests, validate,
//! topological sort by declared dependencies.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use crate::types::*;

/// Scan `plugins_dir` for subdirectories containing `manifest.json`.
/// Returns validated manifests + their directory paths in dependency order
/// (topological sort — a plugin's deps always appear before it).
pub fn discover(plugins_dir: &Path) -> Result<Vec<(PluginManifest, PathBuf)>> {
    if !plugins_dir.is_dir() {
        return Err(PluginError::Discovery(format!(
            "plugin directory does not exist: {}",
            plugins_dir.display()
        )));
    }

    let mut entries: Vec<(PluginManifest, PathBuf)> = Vec::new();

    for entry in fs::read_dir(plugins_dir)
        .map_err(|e| PluginError::Discovery(format!("cannot list plugins: {e}")))?
    {
        let entry = entry.map_err(|e| PluginError::Discovery(format!("read_dir entry: {e}")))?;
        if !entry.file_type().is_ok_and(|t| t.is_dir()) {
            continue;
        }

        let manifest_path = entry.path().join(MANIFEST_FILE);
        let component_path = entry.path().join(COMPONENT_FILE);

        if !manifest_path.exists() {
            continue; // skip dirs without manifest
        }

        let manifest_str = fs::read_to_string(&manifest_path).map_err(|e| {
            PluginError::Discovery(format!("cannot read {}: {e}", manifest_path.display()))
        })?;
        let manifest: PluginManifest = serde_json::from_str(&manifest_str).map_err(|e| {
            PluginError::Discovery(format!("invalid manifest {}: {e}", manifest_path.display()))
        })?;

        // Validate id matches directory name.
        let dir_name = entry.file_name();
        let dir_name_str = dir_name.to_string_lossy();
        if manifest.id != *dir_name_str {
            return Err(PluginError::Manifest {
                id: manifest.id.clone(),
                message: format!(
                    "manifest id `{}` does not match directory name `{dir_name_str}`",
                    manifest.id
                ),
            });
        }

        // Validate capability names are in the known set.
        validate_capabilities(&manifest)?;

        // Component file must exist.
        if !component_path.exists() {
            return Err(PluginError::Wasm {
                id: manifest.id.clone(),
                message: format!("component not found: {}", component_path.display()),
            });
        }

        entries.push((manifest, entry.path()));
    }

    // Topological sort by dependencies.
    topo_sort(&mut entries)?;

    Ok(entries)
}

/// Phase 0 known capability set — matches ADR-054 §7 table.
const KNOWN_CAPS: &[&str] = &[
    "vault:read",
    "vault:write",
    "metadata:read",
    "editor:cm6",
    "ui:register",
    "net:http",
    "storage:kv",
    "search:query",
];

fn validate_capabilities(m: &PluginManifest) -> Result<()> {
    let known: HashSet<&str> = KNOWN_CAPS.iter().copied().collect();
    for cap in &m.capabilities {
        if !known.contains(cap.as_str()) {
            return Err(PluginError::Manifest {
                id: m.id.clone(),
                message: format!("unknown capability `{cap}`"),
            });
        }
    }
    Ok(())
}

/// Sort `entries` so every plugin appears after its declared dependencies.
/// Returns an error on cycles or missing dependencies.
fn topo_sort(entries: &mut [(PluginManifest, PathBuf)]) -> Result<()> {
    // Index by id.
    let id_set: HashSet<&PluginId> = entries.iter().map(|(m, _)| &m.id).collect();
    // Build adjacency: from dep → to plugin.
    let mut graph: HashMap<&PluginId, Vec<&PluginId>> = HashMap::new();
    for (m, _) in entries.iter() {
        for dep in &m.dependencies {
            if !id_set.contains(dep) {
                return Err(PluginError::Discovery(format!(
                    "plugin `{}` depends on `{dep}` which is not present",
                    m.id
                )));
            }
            graph.entry(dep).or_default().push(&m.id);
        }
    }

    // Kahn's algorithm: in_degree = number of declared deps; deps always
    // precede dependents in the output.
    let in_degree: HashMap<&PluginId, usize> = entries
        .iter()
        .map(|(m, _)| (&m.id, m.dependencies.len()))
        .collect();
    let mut queue: Vec<&PluginId> = in_degree
        .iter()
        .filter(|(_, &d)| d == 0)
        .map(|(&id, _)| id)
        .collect();
    let mut sorted: Vec<usize> = Vec::new(); // indices into entries
    let id_to_idx: HashMap<&PluginId, usize> = entries
        .iter()
        .enumerate()
        .map(|(i, (m, _))| (&m.id, i))
        .collect();
    let mut visited = HashSet::new();
    let mut in_deg: HashMap<&PluginId, usize> = in_degree;

    while let Some(id) = queue.pop() {
        if visited.contains(id) {
            continue;
        }
        visited.insert(id);
        sorted.push(id_to_idx[id]);
        if let Some(deps_of_id) = graph.get(id) {
            for &dep_of_id in deps_of_id {
                if let Some(d) = in_deg.get_mut(dep_of_id) {
                    *d -= 1;
                    if *d == 0 {
                        queue.push(dep_of_id);
                    }
                }
            }
        }
    }

    if sorted.len() != entries.len() {
        return Err(PluginError::Discovery(
            "dependency cycle detected in plugins".to_string(),
        ));
    }

    // Reorder entries.
    let original = entries.to_owned();
    for (i, idx) in sorted.into_iter().enumerate() {
        entries[i] = original[idx].clone();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_valid_manifest() {
        let m = PluginManifest {
            id: "test-plugin".into(),
            name: "Test".into(),
            version: "0.1.0".into(),
            min_basalt_version: "0.1.0".into(),
            api_version: "0.1.0".into(),
            description: "test".into(),
            author: "".into(),
            homepage: "".into(),
            capabilities: vec!["storage:kv".into()],
            dependencies: vec![],
        };
        assert!(validate_capabilities(&m).is_ok());
    }

    #[test]
    fn reject_unknown_capability() {
        let m = PluginManifest {
            id: "bad".into(),
            name: "Bad".into(),
            version: "0.1.0".into(),
            min_basalt_version: "0.1.0".into(),
            api_version: "0.1.0".into(),
            description: "".into(),
            author: "".into(),
            homepage: "".into(),
            capabilities: vec!["hack:everything".into()],
            dependencies: vec![],
        };
        assert!(validate_capabilities(&m).is_err());
    }
}
