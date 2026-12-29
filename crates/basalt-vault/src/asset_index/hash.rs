/// Compute the raw 16-byte MD5 digest of a byte slice.
pub fn compute_md5_bytes(data: &[u8]) -> [u8; 16] {
    md5::compute(data).0
}

/// Compute MD5 hex-digest of a byte slice.
pub fn compute_md5(data: &[u8]) -> String {
    basalt_types::asset::content_hash_to_hex(&compute_md5_bytes(data))
}
