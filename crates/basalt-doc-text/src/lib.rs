mod office;

use std::path::Path;

/// Maximum document size (50 MiB) to extract into memory during indexing.
pub const MAX_DOC_BYTES: usize = 50 * 1024 * 1024;

/// Extract text content from a file based on its extension.
/// Returns `None` for unsupported file types, files exceeding [`MAX_DOC_BYTES`],
/// or documents with no extractable text layer.
pub fn extract_text(path: &Path, bytes: &[u8]) -> Option<String> {
    if bytes.len() > MAX_DOC_BYTES {
        return None;
    }
    let ext = path.extension()?.to_str()?;
    if ext.eq_ignore_ascii_case("pdf") {
        return pdf_extract::extract_text_from_mem(bytes)
            .ok()
            .filter(|s| !s.trim().is_empty());
    }
    if ext.eq_ignore_ascii_case("docx")
        || ext.eq_ignore_ascii_case("pptx")
        || ext.eq_ignore_ascii_case("xlsx")
        || ext.eq_ignore_ascii_case("odt")
    {
        return office::extract_office_text(bytes);
    }
    None
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_unsupported_returns_none() {
        let pdf_bytes = b"not a pdf";
        let path = std::path::Path::new("image.jpg");
        let text = extract_text(path, pdf_bytes);
        assert!(text.is_none());
    }

    fn build_minimal_pdf(stream_body: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(b"%PDF-1.4\n");
        let obj1_off = out.len();
        out.extend_from_slice(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
        let obj2_off = out.len();
        out.extend_from_slice(b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
        let obj3_off = out.len();
        out.extend_from_slice(
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
        );
        let obj4_off = out.len();
        out.extend_from_slice(
            format!("4 0 obj\n<< /Length {} >>\nstream\n", stream_body.len()).as_bytes(),
        );
        out.extend_from_slice(stream_body);
        out.extend_from_slice(b"\nendstream\nendobj\n");
        let obj5_off = out.len();
        out.extend_from_slice(
            b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        );
        let xref_off = out.len();
        out.extend_from_slice(b"xref\n0 6\n0000000000 65535 f \n");
        for off in [obj1_off, obj2_off, obj3_off, obj4_off, obj5_off] {
            out.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
        }
        out.extend_from_slice(
            format!("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref_off}\n%%EOF\n")
                .as_bytes(),
        );
        out
    }

    #[test]
    fn test_one_page_pdf_extracts_exact_text() {
        let pdf = build_minimal_pdf(b"BT /F1 12 Tf 72 720 Td (Hello Basalt PDF) Tj ET");
        let extracted = extract_text(Path::new("one_page.pdf"), &pdf);
        assert_eq!(
            extracted.as_deref().map(str::trim),
            Some("Hello Basalt PDF")
        );
    }

    #[test]
    fn test_scanned_or_invalid_pdf_returns_none() {
        let empty_pdf = build_minimal_pdf(b"");
        assert!(extract_text(Path::new("scanned.pdf"), &empty_pdf).is_none());
        assert!(extract_text(Path::new("corrupt.pdf"), b"%PDF-1.4 truncated").is_none());
    }

    #[test]
    fn test_docx_deflate_zip_extracts_paragraphs() {
        use flate2::{write::DeflateEncoder, Compression};
        use std::io::Write;

        let xml = b"<w:document><w:body><w:p><w:r><w:t>Hello &amp; Welcome</w:t></w:r></w:p><w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p></w:body></w:document>";
        let mut enc = DeflateEncoder::new(Vec::new(), Compression::default());
        enc.write_all(xml).unwrap();
        let compressed = enc.finish().unwrap();

        let name = b"word/document.xml";
        let mut zip_bytes = Vec::new();
        zip_bytes.extend_from_slice(b"PK\x03\x04");
        zip_bytes.extend_from_slice(&20u16.to_le_bytes());
        zip_bytes.extend_from_slice(&0u16.to_le_bytes());
        zip_bytes.extend_from_slice(&8u16.to_le_bytes());
        zip_bytes.extend_from_slice(&0u32.to_le_bytes());
        zip_bytes.extend_from_slice(&0u32.to_le_bytes());
        zip_bytes.extend_from_slice(&(compressed.len() as u32).to_le_bytes());
        zip_bytes.extend_from_slice(&(xml.len() as u32).to_le_bytes());
        zip_bytes.extend_from_slice(&(name.len() as u16).to_le_bytes());
        zip_bytes.extend_from_slice(&0u16.to_le_bytes());
        zip_bytes.extend_from_slice(name);
        zip_bytes.extend_from_slice(&compressed);

        let extracted = extract_text(Path::new("notes.docx"), &zip_bytes).unwrap();
        assert_eq!(extracted, "Hello & Welcome Second paragraph");
    }
}
