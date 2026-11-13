//! Asset-type / content inference helpers — detect a file's extension from
//! its name or magic bytes.
//!
//! The extension set itself lives in [`crate::asset_format`] (the one
//! capability table). Both functions here return a canonical extension from
//! that table, so a pasted `.avif`, `.tiff` or `.m4a` keeps its real extension
//! instead of falling through to `bin`.

use crate::asset_format;

/// Extension from the last `.` segment of a name, if the table knows it.
#[must_use]
pub fn infer_ext_from_name(name: &str) -> Option<&'static str> {
    let ext = asset_format::extension_of(name);
    asset_format::lookup(ext).map(|row| row.ext)
}

/// Try to guess extension from file magic bytes.
///
/// Only formats whose signature is unambiguous are listed; anything else falls
/// back to the name, then to `bin`.
#[must_use]
pub fn infer_ext_from_data(data: &[u8]) -> Option<&'static str> {
    if data.len() < 8 {
        return None;
    }
    // BMP: "BM" plus a DIB header size the format actually defines. A bare "BM"
    // would also match plain text, so the header size is the check.
    if data.len() >= 18 && &data[..2] == b"BM" {
        const DIB_HEADER_SIZES: [u32; 7] = [12, 40, 52, 56, 64, 108, 124];
        let dib = u32::from_le_bytes([data[14], data[15], data[16], data[17]]);
        if DIB_HEADER_SIZES.contains(&dib) {
            return Some("bmp");
        }
    }
    if data.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some("png");
    }
    if data.starts_with(b"\xff\xd8\xff") {
        return Some("jpg");
    }
    if data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a") {
        return Some("gif");
    }
    if data.starts_with(b"RIFF") && data.len() > 12 && &data[8..12] == b"WEBP" {
        return Some("webp");
    }
    if data.starts_with(b"fLaC") {
        return Some("flac");
    }
    if data.starts_with(b"OggS") {
        return Some("ogg");
    }
    if data.starts_with(b"II*\0") || data.starts_with(b"MM\0*") {
        return Some("tiff");
    }
    if data.starts_with(b"%PDF") {
        return Some("pdf");
    }
    if data.starts_with(b"ID3") {
        return Some("mp3");
    }
    if is_isobmff(data) {
        // MP4/MOV/M4A/AVIF/HEIC all share the `ftyp` box; the brand decides.
        return Some(ftyp_extension(data));
    }
    None
}

/// `size(4) + "ftyp"` at offset 4 — the ISO base media file format signature.
fn is_isobmff(data: &[u8]) -> bool {
    data.len() > 12 && &data[4..8] == b"ftyp"
}

/// Map an ISOBMFF major brand to the extension we should name the file with.
/// Brands outside the table are treated as `mp4`, matching the previous
/// behaviour for unknown video payloads.
fn ftyp_extension(data: &[u8]) -> &'static str {
    let brand = data.get(8..12).unwrap_or(b"");
    match brand {
        b"avif" | b"avis" => "avif",
        b"heic" | b"heix" | b"hevc" | b"hevx" | b"mif1" | b"msf1" => "heic",
        b"M4A " | b"M4B " => "m4a",
        b"qt  " => "mov",
        _ => "mp4",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bmp_needs_a_known_dib_header() {
        let mut bmp = Vec::from(*b"BM");
        bmp.extend_from_slice(&[0u8; 12]);
        bmp.extend_from_slice(&40u32.to_le_bytes());
        assert_eq!(infer_ext_from_data(&bmp), Some("bmp"));

        // "BM" followed by a size the format does not define is not a bitmap.
        let mut bogus = Vec::from(*b"BM");
        bogus.extend_from_slice(&[0u8; 12]);
        bogus.extend_from_slice(&7u32.to_le_bytes());
        assert_eq!(infer_ext_from_data(&bogus), None);
    }

    #[test]
    fn name_keeps_known_extensions() {
        assert_eq!(infer_ext_from_name("photo.avif"), Some("avif"));
        assert_eq!(infer_ext_from_name("scan.TIFF"), Some("tiff"));
        assert_eq!(infer_ext_from_name("memo.m4a"), Some("m4a"));
        assert_eq!(infer_ext_from_name("voice.opus"), Some("opus"));
        assert_eq!(infer_ext_from_name("clip.webm"), Some("webm"));
        assert_eq!(infer_ext_from_name("chart.jpg"), Some("jpg"));
    }

    #[test]
    fn unknown_or_absent_extensions_are_none() {
        assert_eq!(infer_ext_from_name("archive.zip"), None);
        assert_eq!(infer_ext_from_name("noext"), None);
        assert_eq!(infer_ext_from_name(".gitignore"), None);
    }

    #[test]
    fn magic_bytes_cover_the_formats_that_used_to_become_bin() {
        assert_eq!(infer_ext_from_data(b"fLaC\0\0\0\x22"), Some("flac"));
        assert_eq!(infer_ext_from_data(b"OggS\0\x02\0\0\0\0"), Some("ogg"));
        assert_eq!(infer_ext_from_data(b"II*\0\x08\0\0\0"), Some("tiff"));
        assert_eq!(infer_ext_from_data(b"MM\0*\0\0\0\x08"), Some("tiff"));
        assert_eq!(infer_ext_from_data(b"ID3\x04\0\0\0\0\0\0"), Some("mp3"));
    }

    #[test]
    fn isobmff_brand_picks_the_extension() {
        let boxed = |brand: &[u8; 4]| {
            let mut v = vec![0, 0, 0, 0x20];
            v.extend_from_slice(b"ftyp");
            v.extend_from_slice(brand);
            v.extend_from_slice(&[0, 0, 0, 0]);
            v
        };
        assert_eq!(infer_ext_from_data(&boxed(b"avif")), Some("avif"));
        assert_eq!(infer_ext_from_data(&boxed(b"M4A ")), Some("m4a"));
        assert_eq!(infer_ext_from_data(&boxed(b"qt  ")), Some("mov"));
        assert_eq!(infer_ext_from_data(&boxed(b"isom")), Some("mp4"));
    }

    #[test]
    fn short_or_unknown_input_is_none() {
        assert_eq!(infer_ext_from_data(b"abc"), None);
        assert_eq!(infer_ext_from_data(b"random data here"), None);
    }
}
