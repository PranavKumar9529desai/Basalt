//! Gate 8: the `Content-Type` ↔ magic-bytes agreement table.
//!
//! The enumerated image types are PNG, JPEG, GIF, WebP, AVIF and BMP; SVG is
//! text and gets its own strict textual branch. There is no fallback: an
//! unlisted `Content-Type`, or a body whose signature disagrees with the
//! declared type, is a hard error.

use basalt_types::infer_ext_from_data;

use crate::FetchError;

/// Declared media type → the extension the body must sniff as.
fn expected_ext(media_type: &str) -> Option<&'static str> {
    let ext = match media_type {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/avif" => "avif",
        "image/bmp" => "bmp",
        "image/svg+xml" => "svg",
        _ => return None,
    };
    Some(ext)
}

/// Validate `bytes` against the declared `content_type` and return the
/// canonical extension. SVG is text, so it is checked textually; everything
/// else must match [`basalt_types::infer_ext_from_data`].
pub(crate) fn validate(content_type: &str, bytes: &[u8]) -> Result<&'static str, FetchError> {
    let media_type = content_type
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();

    if !media_type.starts_with("image/") {
        return Err(FetchError::UnsupportedContentType(media_type));
    }
    let expected = expected_ext(&media_type)
        .ok_or_else(|| FetchError::UnsupportedContentType(media_type.clone()))?;

    if expected == "svg" {
        return if is_svg_document(bytes) {
            Ok("svg")
        } else {
            Err(FetchError::SvgNotTextual)
        };
    }

    match sniff(bytes) {
        Some(found) if found == expected => Ok(expected),
        found => Err(FetchError::ContentTypeMismatch {
            content_type: media_type,
            sniffed: found,
        }),
    }
}

/// `infer_ext_from_data` covers PNG/JPEG/GIF/WebP/AVIF (and other formats);
/// BMP is not in that table, so its signature is checked here.
fn sniff(bytes: &[u8]) -> Option<&'static str> {
    infer_ext_from_data(bytes).or_else(|| is_bmp(bytes).then_some("bmp"))
}

/// `BM` plus a known DIB header size at offset 14. A bare `BM` prefix is too
/// weak to accept on its own.
fn is_bmp(bytes: &[u8]) -> bool {
    const DIB_HEADER_SIZES: [u32; 7] = [12, 40, 52, 56, 64, 108, 124];
    if bytes.len() < 18 || &bytes[..2] != b"BM" {
        return false;
    }
    let dib = u32::from_le_bytes([bytes[14], bytes[15], bytes[16], bytes[17]]);
    DIB_HEADER_SIZES.contains(&dib)
}

/// A strict textual check: valid UTF-8, no NUL, and `<svg` as the root element
/// after the optional BOM, XML declaration, comments and doctype.
fn is_svg_document(bytes: &[u8]) -> bool {
    let Ok(text) = std::str::from_utf8(bytes) else {
        return false;
    };
    if text.contains('\0') {
        return false;
    }
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut rest = text.trim_start();
    loop {
        // A design tool writes `<?xml ...?>\n<svg`, so the prolog loop must
        // re-trim before deciding there is nothing left to skip.
        rest = rest.trim_start();
        if rest.starts_with("<?") {
            rest = after(rest, "?>");
        } else if rest.starts_with("<!--") {
            rest = after(rest, "-->");
        } else if rest.len() >= 9 && rest[..9].eq_ignore_ascii_case("<!DOCTYPE") {
            rest = after(rest, ">");
        } else {
            break;
        }
    }
    let rest = rest.trim_start();
    let Some(rest) = rest.strip_prefix("<svg") else {
        return false;
    };
    rest.starts_with(|c: char| c.is_ascii_whitespace() || c == '>' || c == '/')
}

/// Text after the first `delimiter`; empty when the delimiter is missing, so a
/// truncated preamble fails the `<svg` check that follows.
fn after<'a>(text: &'a str, delimiter: &str) -> &'a str {
    text.find(delimiter)
        .map_or("", |idx| &text[idx + delimiter.len()..])
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR";

    /// Design tools export a prolog followed by a newline; the prolog loop must
    /// re-trim or every real SVG is rejected.
    #[test]
    fn an_svg_with_a_newline_after_the_prolog_is_accepted() {
        let svg = b"<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\"/>";
        assert!(is_svg_document(svg));

        let commented = b"<!-- exported -->\n  <svg xmlns=\"http://www.w3.org/2000/svg\"/>";
        assert!(is_svg_document(commented));
    }

    #[test]
    fn markup_that_is_not_an_svg_is_rejected() {
        assert!(!is_svg_document(b"<!DOCTYPE html>\n<html></html>"));
        assert!(!is_svg_document(b"<div>not svg</div>"));
    }
    const JPG: &[u8] = b"\xff\xd8\xff\xe0\x00\x10JFIF";
    const GIF: &[u8] = b"GIF89a\x01\x00\x01\x00";
    const WEBP: &[u8] = b"RIFF\x24\x00\x00\x00WEBPVP8 ";
    const AVIF: &[u8] = b"\x00\x00\x00\x20ftypavif\x00\x00\x00\x00";
    const SVG: &[u8] = br#"<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>"#;

    fn bmp() -> Vec<u8> {
        let mut v = vec![0u8; 54];
        v[..2].copy_from_slice(b"BM");
        v[14..18].copy_from_slice(&40u32.to_le_bytes());
        v
    }

    #[test]
    fn enumerated_types_agree_with_their_magic_bytes() {
        assert_eq!(validate("image/png", PNG).unwrap(), "png");
        assert_eq!(validate("image/jpeg", JPG).unwrap(), "jpg");
        assert_eq!(validate("image/gif", GIF).unwrap(), "gif");
        assert_eq!(validate("image/webp", WEBP).unwrap(), "webp");
        assert_eq!(validate("image/avif", AVIF).unwrap(), "avif");
        assert_eq!(validate("image/bmp", &bmp()).unwrap(), "bmp");
        assert_eq!(validate("image/png; charset=binary", PNG).unwrap(), "png");
    }

    #[test]
    fn svg_needs_a_textual_svg_root() {
        assert_eq!(validate("image/svg+xml", SVG).unwrap(), "svg");
        assert_eq!(
            validate("image/svg+xml", br#"<svg xmlns="http://www.w3.org/2000/svg"/>"#).unwrap(),
            "svg"
        );
        assert_eq!(
            validate(
                "image/svg+xml",
                "\u{feff}\n<!-- c --><!DOCTYPE svg><svg></svg>".as_bytes()
            )
            .unwrap(),
            "svg"
        );
        assert!(matches!(
            validate("image/svg+xml", b"<html><body>hi</body></html>"),
            Err(FetchError::SvgNotTextual)
        ));
        assert!(matches!(
            validate("image/svg+xml", b"\x89PNG\r\n\x1a\n"),
            Err(FetchError::SvgNotTextual)
        ));
    }

    #[test]
    fn html_declared_as_png_is_a_mismatch() {
        assert!(matches!(
            validate("image/png", b"<!DOCTYPE html><html></html>"),
            Err(FetchError::ContentTypeMismatch { sniffed: None, .. })
        ));
    }

    #[test]
    fn declared_type_must_equal_the_sniffed_one() {
        assert!(matches!(
            validate("image/png", JPG),
            Err(FetchError::ContentTypeMismatch {
                sniffed: Some("jpg"),
                ..
            })
        ));
        assert!(matches!(
            validate("image/webp", PNG),
            Err(FetchError::ContentTypeMismatch {
                sniffed: Some("png"),
                ..
            })
        ));
    }

    #[test]
    fn unlisted_or_non_image_types_are_refused() {
        assert!(matches!(
            validate("image/tiff", b"II*\0\x08\0\0\0"),
            Err(FetchError::UnsupportedContentType(_))
        ));
        assert!(matches!(
            validate("text/html", b"<svg></svg>"),
            Err(FetchError::UnsupportedContentType(_))
        ));
        assert!(matches!(
            validate("application/octet-stream", PNG),
            Err(FetchError::UnsupportedContentType(_))
        ));
    }

    #[test]
    fn weak_bmp_signature_is_refused() {
        assert!(matches!(
            validate("image/bmp", b"BM"),
            Err(FetchError::ContentTypeMismatch { sniffed: None, .. })
        ));
    }
}
