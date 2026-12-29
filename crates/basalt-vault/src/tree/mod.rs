pub mod binary;
pub mod build;
pub mod types;

pub use binary::{decode_flat_tree_binary, encode_flat_tree_binary};
pub use build::{
    build_flat_tree, build_flat_tree_sorted, build_flat_tree_warm, build_flat_tree_warm_sorted,
    fast_scan_flat_tree, fast_scan_flat_tree_sorted, hydrate_leaf_kinds, natural_cmp, path_timestamps, sort_flat_tree,
};
pub use types::{FlatTreeNode, NodeKind};
