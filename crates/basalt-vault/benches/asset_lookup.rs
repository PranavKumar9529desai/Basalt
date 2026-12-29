//! Cost of the paste-path content-hash dedup lookup: index bucket vs the
//! linear scan it replaced, over a 25 000-asset index.

use std::hint::black_box;
use std::path::Path;

use basalt_types::{AssetInfo, FileType};
use basalt_vault::asset_index::AssetIndex;
use criterion::{criterion_group, criterion_main, Criterion};

const ASSET_COUNT: usize = 25_000;

fn build_index() -> (AssetIndex, String, String) {
    let mut index = AssetIndex::new();
    let mut probe_hash = String::new();
    let mut probe_dir = String::new();
    for i in 0..ASSET_COUNT {
        let dir = format!("_attachments/note-{:04}", i % 5_000);
        let file_name = format!("image-{i}.png");
        // Distinct 32-hex MD5-shaped hashes, so no bucket holds more than one candidate.
        let content_hash = format!("{:032x}", (i as u32).wrapping_mul(2_654_435_761));
        if i == ASSET_COUNT / 2 {
            probe_hash = content_hash.clone();
            probe_dir = dir.clone();
        }
        index.upsert(AssetInfo {
            path: format!("{dir}/{file_name}").into(),
            file_type: FileType::Image,
            mime_type: "image/png".into(),
            size_bytes: 1024,
            content_hash: basalt_types::asset::content_hash_from_hex(&content_hash),
            width: None,
            height: None,
            embeds_by: Vec::new().into(),
            linked_by: Vec::new().into(),
        });
    }
    (index, probe_hash, probe_dir)
}

fn bench_asset_lookup(c: &mut Criterion) {
    let (index, hash, dir) = build_index();
    let mut group = c.benchmark_group("asset_lookup");

    group.bench_function("find_by_hash_in_dir", |b| {
        b.iter(|| {
            black_box(
                index
                    .find_by_hash_in_dir(black_box(&hash), black_box(&dir))
                    .is_some(),
            )
        })
    });

    group.bench_function("linear_scan", |b| {
        b.iter(|| {
            black_box(index.iter().any(|asset| {
                asset.content_hash == basalt_types::asset::content_hash_from_hex(&hash)
                    && Path::new(asset.path.as_str())
                        .parent()
                        .and_then(|p| p.to_str())
                        .map(|p| p == dir)
                        .unwrap_or(false)
            }))
        })
    });

    group.finish();
}

criterion_group!(benches, bench_asset_lookup);
criterion_main!(benches);
