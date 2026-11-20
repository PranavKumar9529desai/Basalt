# Crate structure

- Status: accepted

Rust crates use hyphenated names and one responsibility each, replacing the old catch-all `basalt_core` / `basalt_fs` split. Clear ownership keeps the backend comprehensible as it grew from four crates into the domain-crate workspace.
