//! Plugin discovery: scan plugin directory, parse manifests, validate,
//! topological sort by declared dependencies.
//!
//! Discovery is **per-plugin fallible**: one bad manifest, unknown capability,
//! missing component, broken dependency or dependency cycle never fails the
//! whole boot — the offending plugin lands in `Discover::failed` so `boot` can
//! log it, mark it `Failed { reason }`, and carry on (ADR-054 §5 error
//! isolation). The only hard error is an unreadable plugins directory.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use crate::types::*;

/// Result of scanning the plugins directory.
pub struct Discover {
    /// Validated plugins, in dependency order (a plugin's deps precede it).
    pub ready: Vec<(PluginManifest, PathBuf)>,
    /// Plugins that could not be loaded, with the reason.
    pub failed: Vec<FailedPlugin>,
}

/// A plugin that failed discovery. `id` is the manifest id when parseable,
/// otherwise the directory name (so the failure is still attributable).
pub struct FailedPlugin {
    pub id: PluginId,
    pub dir: PathBuf,
    pub reason: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct SimpleSemver {
    pub major: u32,
    pub minor: u32,
    pub patch: u32,
}

impl SimpleSemver {
    pub(crate) fn parse(s: &str) -> Option<Self> {
        let clean = s.trim().trim_start_matches('v');
        let version_part = clean.split('-').next()?.trim();
        let mut parts = version_part.split('.');
        let major = parts.next()?.parse::<u32>().ok()?;
        let minor = parts.next().unwrap_or("0").parse::<u32>().ok()?;
        let patch = parts.next().unwrap_or("0").parse::<u32>().ok()?;
        Some(Self { major, minor, patch })
    }
}

fn validate_versions(manifest: &PluginManifest, config: &PluginConfig) -> std::result::Result<(), String> {
    if !manifest.min_basalt_version.trim().is_empty() {
        let req_app = SimpleSemver::parse(&manifest.min_basalt_version).ok_or_else(|| {
            format!("invalid minBasaltVersion `{}`", manifest.min_basalt_version)
        })?;
        let current_app = SimpleSemver::parse(&config.app_version).unwrap_or(SimpleSemver {
            major: 0,
            minor: 2,
            patch: 0,
        });
        if req_app > current_app {
            return Err(format!(
                "requires Basalt >= {}, but running {}",
                manifest.min_basalt_version, config.app_version
            ));
        }
    }

    if !manifest.api_version.trim().is_empty() {
        let req_api = SimpleSemver::parse(&manifest.api_version).ok_or_else(|| {
            format!("invalid apiVersion `{}`", manifest.api_version)
        })?;
        let host_api = SimpleSemver::parse(&config.api_version).unwrap_or(SimpleSemver {
            major: 0,
            minor: 1,
            patch: 0,
        });
        if req_api.major != host_api.major || req_api.minor != host_api.minor {
            return Err(format!(
                "requires WIT apiVersion {}, but host supports {}",
                manifest.api_version, config.api_version
            ));
        }
    }

    Ok(())
}

/// Scan `plugins_dir` for subdirectories containing `manifest.json`, isolating
/// per-plugin failures (see module docs).
pub fn discover(plugins_dir: &Path, config: &PluginConfig) -> Result<Discover> {
    if !plugins_dir.is_dir() {
        return Err(PluginError::Discovery(format!(
            "plugin directory does not exist: {}",
            plugins_dir.display()
        )));
    }

    // Collect candidate dirs first so ordering is deterministic (read_dir
    // order is unspecified).
    let mut dirs: Vec<PathBuf> = Vec::new();
    for entry in fs::read_dir(plugins_dir)
        .map_err(|e| PluginError::Discovery(format!("cannot list plugins: {e}")))?
    {
        let entry = entry.map_err(|e| PluginError::Discovery(format!("read_dir entry: {e}")))?;
        if !entry.file_type().is_ok_and(|t| t.is_dir()) {
            continue;
        }
        if !entry.path().join(MANIFEST_FILE).exists() {
            continue; // not a plugin dir
        }
        dirs.push(entry.path());
    }
    dirs.sort();

    let mut ready = Vec::new();
    let mut failed = Vec::new();
    for dir in dirs {
        match load_plugin(&dir, config) {
            Ok(entry) => ready.push(entry),
            Err(failed_plugin) => failed.push(failed_plugin),
        }
    }

    // A plugin whose declared dependency is missing or already failed cannot
    // load; propagate that transitively.
    isolate_broken_deps(&mut ready, &mut failed);
    // Dependencies are now guaranteed present, so the only remaining ordering
    // failure is a cycle — which fails just the cycle members.
    topo_sort(&mut ready, &mut failed);

    Ok(Discover { ready, failed })
}

/// Validate one plugin directory into a ready entry or a failure.
fn load_plugin(
    dir: &Path,
    config: &PluginConfig,
) -> std::result::Result<(PluginManifest, PathBuf), FailedPlugin> {
    let dir_name = dir
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    let fail = |id: PluginId, reason: String| FailedPlugin {
        id,
        dir: dir.to_path_buf(),
        reason,
    };

    let manifest_path = dir.join(MANIFEST_FILE);
    let manifest_str = fs::read_to_string(&manifest_path).map_err(|e| {
        fail(
            PluginId::from(dir_name.clone()),
            format!("cannot read manifest: {e}"),
        )
    })?;
    let manifest: PluginManifest = serde_json::from_str(&manifest_str).map_err(|e| {
        fail(
            PluginId::from(dir_name.clone()),
            format!("invalid manifest: {e}"),
        )
    })?;

    if manifest.id != dir_name {
        return Err(fail(
            manifest.id.clone(),
            format!(
                "manifest id `{}` does not match directory name `{dir_name}`",
                manifest.id
            ),
        ));
    }

    if let Err(e) = validate_capabilities(&manifest) {
        return Err(fail(manifest.id.clone(), e.to_string()));
    }

    if let Err(reason) = validate_versions(&manifest, config) {
        return Err(fail(manifest.id.clone(), reason));
    }

    let component_path = dir.join(COMPONENT_FILE);
    if !component_path.exists() {
        return Err(fail(
            manifest.id.clone(),
            format!("component not found: {}", component_path.display()),
        ));
    }

    Ok((manifest, dir.to_path_buf()))
}

/// Move any ready plugin whose declared dependency is not itself ready into
/// `failed` (repeating until stable, so failure propagates down the graph).
fn isolate_broken_deps(ready: &mut Vec<(PluginManifest, PathBuf)>, failed: &mut Vec<FailedPlugin>) {
    loop {
        let ready_ids: HashSet<PluginId> = ready.iter().map(|(m, _)| m.id.clone()).collect();
        let failed_ids: HashSet<PluginId> = failed.iter().map(|f| f.id.clone()).collect();
        let mut moved = false;
        let mut i = 0;
        while i < ready.len() {
            let missing = ready[i]
                .0
                .dependencies
                .iter()
                .find(|dep| !ready_ids.contains(*dep))
                .cloned();
            match missing {
                Some(dep) => {
                    let (manifest, dir) = ready.remove(i);
                    let reason = if failed_ids.contains(&dep) {
                        format!("dependency `{dep}` failed to load")
                    } else {
                        format!("dependency `{dep}` is not present")
                    };
                    failed.push(FailedPlugin {
                        id: manifest.id,
                        dir,
                        reason,
                    });
                    moved = true;
                }
                None => i += 1,
            }
        }
        if !moved {
            return;
        }
    }
}

/// Order `ready` so dependencies precede dependents (Kahn). Any plugin left
/// unordered sits in a dependency cycle: it is moved to `failed` rather than
/// failing the whole boot.
fn topo_sort(ready: &mut Vec<(PluginManifest, PathBuf)>, failed: &mut Vec<FailedPlugin>) {
    let entries = std::mem::take(ready);
    let id_to_idx: HashMap<&PluginId, usize> = entries
        .iter()
        .enumerate()
        .map(|(i, (m, _))| (&m.id, i))
        .collect();

    // out-edges: dep → dependents; in_degree = declared dep count.
    let mut dependents: Vec<Vec<usize>> = vec![Vec::new(); entries.len()];
    let mut in_degree: Vec<usize> = vec![0; entries.len()];
    for (i, (m, _)) in entries.iter().enumerate() {
        in_degree[i] = m.dependencies.len();
        for dep in &m.dependencies {
            if let Some(&dep_idx) = id_to_idx.get(dep) {
                dependents[dep_idx].push(i);
            }
        }
    }

    let mut queue: Vec<usize> = (0..entries.len()).filter(|&i| in_degree[i] == 0).collect();
    let mut ordered: Vec<usize> = Vec::with_capacity(entries.len());
    while let Some(i) = queue.pop() {
        ordered.push(i);
        for &dependent in &dependents[i] {
            in_degree[dependent] -= 1;
            if in_degree[dependent] == 0 {
                queue.push(dependent);
            }
        }
    }

    let ordered_set: HashSet<usize> = ordered.iter().copied().collect();
    *ready = ordered.into_iter().map(|i| entries[i].clone()).collect();
    for (i, (m, dir)) in entries.into_iter().enumerate() {
        if !ordered_set.contains(&i) {
            failed.push(FailedPlugin {
                id: m.id,
                dir,
                reason: "dependency cycle".to_string(),
            });
        }
    }
}

fn validate_capabilities(m: &PluginManifest) -> Result<()> {
    for cap in &m.capabilities {
        if !crate::capabilities::is_known(cap) {
            return Err(PluginError::Manifest {
                id: m.id.clone(),
                message: format!("unknown capability `{cap}`"),
            });
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_plugin(root: &Path, id: &str, deps: &[&str], caps: &[&str]) -> PathBuf {
        let dir = root.join(id);
        fs::create_dir_all(&dir).unwrap();
        let manifest = serde_json::json!({
            "id": id,
            "name": id,
            "version": "0.1.0",
            "minBasaltVersion": "0.1.0",
            "description": "",
            "capabilities": caps,
            "dependencies": deps,
        });
        fs::write(
            dir.join(MANIFEST_FILE),
            serde_json::to_string(&manifest).unwrap(),
        )
        .unwrap();
        fs::write(dir.join(COMPONENT_FILE), b"not-a-real-wasm").unwrap();
        dir
    }

    fn manifest(id: &str, caps: &[&str]) -> PluginManifest {
        PluginManifest {
            id: id.into(),
            name: id.into(),
            version: "0.1.0".into(),
            min_basalt_version: "0.1.0".into(),
            api_version: "0.1.0".into(),
            description: String::new(),
            author: String::new(),
            homepage: String::new(),
            capabilities: caps.iter().map(|c| (*c).to_string()).collect(),
            dependencies: Vec::new(),
        }
    }

    #[test]
    fn validate_valid_manifest() {
        assert!(validate_capabilities(&manifest("test-plugin", &["storage:kv"])).is_ok());
    }

    #[test]
    fn reject_unknown_capability() {
        assert!(validate_capabilities(&manifest("bad", &["hack:everything"])).is_err());
    }

    #[test]
    fn missing_plugins_dir_is_hard_error() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(discover(&tmp.path().join("nope"), &PluginConfig::default()).is_err());
    }

    #[test]
    fn one_bad_plugin_does_not_fail_discovery() {
        let tmp = tempfile::tempdir().unwrap();
        write_plugin(tmp.path(), "good", &[], &["storage:kv"]);
        write_plugin(tmp.path(), "bad", &[], &["hack:everything"]);

        let d = discover(tmp.path(), &PluginConfig::default()).unwrap();
        assert_eq!(d.ready.len(), 1);
        assert_eq!(d.ready[0].0.id, "good");
        assert_eq!(d.failed.len(), 1);
        assert_eq!(d.failed[0].id, "bad");
    }

    #[test]
    fn dependent_of_missing_plugin_fails_alone() {
        let tmp = tempfile::tempdir().unwrap();
        write_plugin(tmp.path(), "good", &[], &["storage:kv"]);
        write_plugin(tmp.path(), "orphan", &["ghost"], &["storage:kv"]);

        let d = discover(tmp.path(), &PluginConfig::default()).unwrap();
        assert_eq!(d.ready.len(), 1);
        assert_eq!(d.ready[0].0.id, "good");
        assert_eq!(d.failed.len(), 1);
        assert_eq!(d.failed[0].id, "orphan");
        assert!(d.failed[0].reason.contains("not present"));
    }

    #[test]
    fn dependency_cycle_marks_members_failed() {
        let tmp = tempfile::tempdir().unwrap();
        write_plugin(tmp.path(), "a", &["b"], &["storage:kv"]);
        write_plugin(tmp.path(), "b", &["a"], &["storage:kv"]);

        let d = discover(tmp.path(), &PluginConfig::default()).unwrap();
        assert!(d.ready.is_empty());
        let ids: HashSet<&str> = d.failed.iter().map(|f| f.id.as_str()).collect();
        assert_eq!(ids, HashSet::from(["a", "b"]));
    }

    #[test]
    fn dependencies_are_ordered_before_dependents() {
        let tmp = tempfile::tempdir().unwrap();
        write_plugin(tmp.path(), "app", &["lib"], &["storage:kv"]);
        write_plugin(tmp.path(), "lib", &[], &["storage:kv"]);

        let d = discover(tmp.path(), &PluginConfig::default()).unwrap();
        let ids: Vec<&str> = d.ready.iter().map(|(m, _)| m.id.as_str()).collect();
        assert_eq!(ids, vec!["lib", "app"]);
        assert!(d.failed.is_empty());
    }

    #[test]
    fn rejects_higher_min_basalt_version() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("future-plugin");
        fs::create_dir_all(&dir).unwrap();
        let manifest = serde_json::json!({
            "id": "future-plugin",
            "name": "future-plugin",
            "version": "1.0.0",
            "minBasaltVersion": "99.0.0",
            "description": "",
            "capabilities": ["storage:kv"],
        });
        fs::write(
            dir.join(MANIFEST_FILE),
            serde_json::to_string(&manifest).unwrap(),
        )
        .unwrap();
        fs::write(dir.join(COMPONENT_FILE), b"not-a-real-wasm").unwrap();

        let d = discover(tmp.path(), &PluginConfig::default()).unwrap();
        assert!(d.ready.is_empty());
        assert_eq!(d.failed.len(), 1);
        assert_eq!(d.failed[0].id, "future-plugin");
        assert!(d.failed[0].reason.contains("requires Basalt >= 99.0.0"));
    }

    #[test]
    fn rejects_incompatible_api_version() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("future-api");
        fs::create_dir_all(&dir).unwrap();
        let manifest = serde_json::json!({
            "id": "future-api",
            "name": "future-api",
            "version": "1.0.0",
            "minBasaltVersion": "0.1.0",
            "apiVersion": "2.0.0",
            "description": "",
            "capabilities": ["storage:kv"],
        });
        fs::write(
            dir.join(MANIFEST_FILE),
            serde_json::to_string(&manifest).unwrap(),
        )
        .unwrap();
        fs::write(dir.join(COMPONENT_FILE), b"not-a-real-wasm").unwrap();

        let d = discover(tmp.path(), &PluginConfig::default()).unwrap();
        assert!(d.ready.is_empty());
        assert_eq!(d.failed.len(), 1);
        assert_eq!(d.failed[0].id, "future-api");
        assert!(d.failed[0].reason.contains("requires WIT apiVersion 2.0.0"));
    }
}
