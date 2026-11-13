//! Re-export of the magic-byte / name sniffers, which now live in
//! `basalt_types::asset_sniff` so domain crates can reuse them without a
//! dependency on this addon crate.

pub(super) use basalt_types::asset_sniff::{infer_ext_from_data, infer_ext_from_name};
