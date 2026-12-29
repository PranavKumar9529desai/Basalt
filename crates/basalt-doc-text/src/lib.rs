//! Text extraction for non-markdown documents (PDF, Office/ODF).
//!
//! Two contracts, both load-bearing:
//!
//! 1. **This module never unwinds.** `pdf-extract` treats malformed input as a
//!    panic condition rather than an error (its issue tracker carries 58 panic
//!    reports, and #125 is titled "Panic as a feature instead"), and our own ZIP
//!    reader indexes raw bytes. Extraction runs inside the *parallel* indexing
//!    pass (`basalt-vault/src/indexer.rs`), where an unwind takes down the whole
//!    batch — not just one document. So every parser call is wrapped in
//!    [`catch_unwind`] and a panic becomes `Skipped`, like any other failure.
//!    A panic still prints through the default hook: swapping the global hook
//!    around a call would race with every other indexing thread, and that is a
//!    worse bug than noisy stderr.
//! 2. **Text arrives per page.** Search needs to say *which* page matched, and
//!    the leaf can open at `#page=N`. Office formats have no page model and
//!    report a single page.
//!
//! Reporting is the caller's job: this module stays pure (no I/O, no logging),
//! so skips are data the indexer can count and surface.

mod office;
mod project;

pub use project::{project, project_with_kind, Extraction, Source, TextUnit};

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;

/// Maximum document size (50 MiB) to extract into memory during indexing.
pub const MAX_DOC_BYTES: usize = 50 * 1024 * 1024;

/// Why a recognised document yielded no indexable text.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SkipReason {
    /// Larger than [`MAX_DOC_BYTES`] — never read into memory.
    OverCap,
    /// The parser rejected the bytes, or panicked trying (this includes
    /// password-protected PDFs, which cannot be decrypted without the password).
    Malformed,
    /// Parsed cleanly, but the pages carry no text layer — a scan or an
    /// image-only PDF. Needs OCR, which is out of scope here.
    NoTextLayer,
}

impl SkipReason {
    /// Stable label for logs and reporting.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::OverCap => "over-cap",
            Self::Malformed => "malformed",
            Self::NoTextLayer => "no-text-layer",
        }
    }
}

/// A document's text, one entry per page.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExtractedDoc {
    /// One entry per page. An empty entry means that page has no text layer.
    pub pages: Vec<String>,
}

impl ExtractedDoc {
    pub fn page_count(&self) -> usize {
        self.pages.len()
    }

    /// The body the full-text index stores — pages joined the same way
    /// upstream's flat `extract_text` joined them, so indexed text is unchanged
    /// by the move to per-page extraction.
    pub fn joined_text(&self) -> String {
        self.pages.join("\n")
    }
}

/// Outcome of one extraction attempt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExtractOutcome {
    Extracted(ExtractedDoc),
    /// Recognised type, nothing indexable. `detail` carries the parser's own
    /// error text (empty when it panicked) for the caller's log line.
    Skipped {
        reason: SkipReason,
        detail: String,
    },
    /// Not a type this module extracts from.
    Unsupported,
}

impl ExtractOutcome {
    /// The skip reason, when the document was recognised but unreadable.
    pub fn skip(&self) -> Option<(SkipReason, &str)> {
        match self {
            Self::Skipped { reason, detail } => Some((*reason, detail.as_str())),
            _ => None,
        }
    }
}

/// Extract a document's pages. Returns [`ExtractOutcome::Unsupported`] for
/// extensions this module does not handle; never panics.
pub fn extract(path: &Path, bytes: &[u8]) -> ExtractOutcome {
    if bytes.len() > MAX_DOC_BYTES {
        // The caller also checks the size before reading, but a second gate here
        // means the cap cannot be bypassed by a new call site.
        return ExtractOutcome::Skipped {
            reason: SkipReason::OverCap,
            detail: format!("{} bytes", bytes.len()),
        };
    }
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return ExtractOutcome::Unsupported;
    };
    if ext.eq_ignore_ascii_case("pdf") {
        return pdf_pages(bytes);
    }
    if ext.eq_ignore_ascii_case("docx")
        || ext.eq_ignore_ascii_case("pptx")
        || ext.eq_ignore_ascii_case("xlsx")
        || ext.eq_ignore_ascii_case("odt")
    {
        return office_text(bytes);
    }
    ExtractOutcome::Unsupported
}

fn pdf_pages(bytes: &[u8]) -> ExtractOutcome {
    // Upstream stops at the first unreadable page and reports no error, so a
    // partial result is indistinguishable from a short document. That is a
    // recall gap, not a crash (see docs/asset-formats-plan.md §Known gaps).
    let pages = match guarded(|| pdf_extract::extract_text_from_mem_by_pages(bytes)) {
        Guarded::Value(Ok(pages)) => pages,
        Guarded::Value(Err(err)) => {
            return ExtractOutcome::Skipped {
                reason: SkipReason::Malformed,
                detail: err.to_string(),
            };
        }
        Guarded::Panicked(detail) => {
            return ExtractOutcome::Skipped {
                reason: SkipReason::Malformed,
                detail,
            };
        }
    };
    if pages.iter().all(|page| page.trim().is_empty()) {
        return ExtractOutcome::Skipped {
            reason: SkipReason::NoTextLayer,
            detail: format!("{} page(s)", pages.len()),
        };
    }
    ExtractOutcome::Extracted(ExtractedDoc { pages })
}

fn office_text(bytes: &[u8]) -> ExtractOutcome {
    match guarded(|| office::extract_office_text(bytes)) {
        Guarded::Value(Some(text)) if !text.trim().is_empty() => {
            ExtractOutcome::Extracted(ExtractedDoc { pages: vec![text] })
        }
        Guarded::Value(_) => ExtractOutcome::Skipped {
            reason: SkipReason::NoTextLayer,
            detail: "office xml produced no text".to_string(),
        },
        Guarded::Panicked(detail) => ExtractOutcome::Skipped {
            reason: SkipReason::Malformed,
            detail,
        },
    }
}

/// Result of running a parser behind the unwind guard.
enum Guarded<T> {
    Value(T),
    /// The parser panicked; carries its message so the caller can log it.
    Panicked(String),
}

/// Run `parse`, turning a panic into [`Guarded::Panicked`] instead of an unwind.
fn guarded<T>(parse: impl FnOnce() -> T) -> Guarded<T> {
    match catch_unwind(AssertUnwindSafe(parse)) {
        Ok(value) => Guarded::Value(value),
        Err(payload) => Guarded::Panicked(panic_detail(&payload)),
    }
}

/// Best-effort message from a panic payload (upstream panics use `&str`/`String`).
fn panic_detail(payload: &Box<dyn std::any::Any + Send>) -> String {
    let message = payload
        .downcast_ref::<&str>()
        .map(|s| (*s).to_string())
        .or_else(|| payload.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "panic with non-string payload".to_string());
    format!("panicked: {message}")
}
#[cfg(test)]
mod tests {
    use super::*;

    /// Minimal but structurally valid PDF with one page per content stream.
    /// Object layout: 1 catalog, 2 pages, 3..=3+n pages, then n content
    /// streams, then the font.
    fn build_pdf(page_streams: &[&[u8]]) -> Vec<u8> {
        let page_count = page_streams.len();
        let first_page = 3;
        let first_content = first_page + page_count;
        let font = first_content + page_count;

        let mut out = Vec::new();
        let mut offsets = Vec::new();
        out.extend_from_slice(b"%PDF-1.4\n");

        offsets.push(out.len());
        out.extend_from_slice(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

        let kids: String = (0..page_count)
            .map(|i| format!("{} 0 R ", first_page + i))
            .collect();
        offsets.push(out.len());
        out.extend_from_slice(
            format!("2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {page_count} >>\nendobj\n")
                .as_bytes(),
        );

        for i in 0..page_count {
            offsets.push(out.len());
            out.extend_from_slice(
                format!(
                    "{} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {} 0 R /Resources << /Font << /F1 {font} 0 R >> >> >>\nendobj\n",
                    first_page + i,
                    first_content + i
                )
                .as_bytes(),
            );
        }

        for (i, stream) in page_streams.iter().enumerate() {
            offsets.push(out.len());
            out.extend_from_slice(
                format!(
                    "{} 0 obj\n<< /Length {} >>\nstream\n",
                    first_content + i,
                    stream.len()
                )
                .as_bytes(),
            );
            out.extend_from_slice(stream);
            out.extend_from_slice(b"\nendstream\nendobj\n");
        }

        offsets.push(out.len());
        out.extend_from_slice(
            format!(
                "{font} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"
            )
            .as_bytes(),
        );

        let xref_off = out.len();
        out.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", font + 1).as_bytes());
        for off in &offsets {
            out.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
        }
        out.extend_from_slice(
            format!(
                "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref_off}\n%%EOF\n",
                font + 1
            )
            .as_bytes(),
        );
        out
    }

    fn page_text(stream: &str) -> String {
        format!("BT /F1 12 Tf 72 720 Td ({stream}) Tj ET")
    }

    #[test]
    fn unsupported_extension_is_reported_as_unsupported() {
        assert_eq!(
            extract(Path::new("image.jpg"), b"not a pdf"),
            ExtractOutcome::Unsupported
        );
        assert_eq!(
            extract(Path::new("noextension"), b"whatever"),
            ExtractOutcome::Unsupported
        );
    }

    #[test]
    fn one_page_pdf_extracts_its_text() {
        let pdf = build_pdf(&[page_text("Hello Basalt PDF").as_bytes()]);
        let outcome = extract(Path::new("one_page.pdf"), &pdf);
        let ExtractOutcome::Extracted(doc) = outcome else {
            panic!("expected extraction, got {outcome:?}");
        };
        assert_eq!(doc.page_count(), 1);
        assert_eq!(doc.pages[0].trim(), "Hello Basalt PDF");
    }

    #[test]
    fn pages_stay_separate_instead_of_collapsing_into_one_string() {
        // The whole point of the per-page API: a search hit must be able to say
        // *which* page matched, and the leaf can open at `#page=N`.
        let pdf = build_pdf(&[
            page_text("first page body").as_bytes(),
            page_text("second page body").as_bytes(),
            page_text("third page body").as_bytes(),
        ]);
        let ExtractOutcome::Extracted(doc) = extract(Path::new("three.pdf"), &pdf) else {
            panic!("expected three pages");
        };
        assert_eq!(doc.page_count(), 3);
        assert!(doc.pages[0].contains("first page body"));
        assert!(doc.pages[1].contains("second page body"));
        assert!(doc.pages[2].contains("third page body"));
        // The indexed body is the pages joined, so recall is unchanged.
        assert!(doc.joined_text().contains("second page body"));
    }

    #[test]
    fn over_cap_documents_are_skipped_before_parsing() {
        let bytes = vec![0u8; MAX_DOC_BYTES + 1];
        let outcome = extract(Path::new("huge.pdf"), &bytes);
        assert_eq!(
            outcome.skip().map(|(reason, _)| reason),
            Some(SkipReason::OverCap)
        );
    }

    #[test]
    fn malformed_pdfs_never_unwind_the_caller() {
        // A panic escaping here would abort an entire parallel indexing batch,
        // not just this document (see the module docs). Every input below must
        // come back as a skip — a panic fails this test loudly.
        //
        // Measured (2026-10-22): these particular inputs trip upstream's *error*
        // path, not its panic path. The panic class is covered by
        // `guard_turns_a_panic_into_data` below; this test locks the contract
        // that nothing unwinds out of `extract`, whatever upstream does.
        let hostile: &[(&str, &[u8])] = &[
            ("truncated header", b"%PDF-1.4 truncated"),
            ("garbage", b"not a pdf at all, but has .pdf in the name"),
            ("empty", b""),
            // Content stream with missing/invalid operands: upstream's panic
            // class (pdf-extract #154, #129) rather than its error class.
            (
                "missing operands",
                b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n\
                  2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n\
                  3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>\nendobj\n\
                  4 0 obj\n<< /Length 9 >>\nstream\nBT Tj Td ET\nendstream\nendobj\n\
                  trailer\n<< /Size 5 /Root 1 0 R >>\n%%EOF\n",
            ),
        ];

        for (name, bytes) in hostile {
            let outcome = extract(Path::new("hostile.pdf"), bytes);
            assert!(
                outcome.skip().is_some(),
                "{name}: expected a skip, got {outcome:?}"
            );
        }
    }

    #[test]
    fn pdf_without_a_text_layer_reports_no_text_layer() {
        let empty_pdf = build_pdf(&[b""]);
        let outcome = extract(Path::new("scanned.pdf"), &empty_pdf);
        assert_eq!(
            outcome.skip().map(|(reason, _)| reason),
            Some(SkipReason::NoTextLayer)
        );
    }

    #[test]
    fn docx_deflate_zip_extracts_paragraphs_as_one_page() {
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

        let ExtractOutcome::Extracted(doc) = extract(Path::new("notes.docx"), &zip_bytes) else {
            panic!("expected docx extraction");
        };
        // Office formats have no page model; they report a single page.
        assert_eq!(doc.page_count(), 1);
        assert_eq!(doc.pages[0], "Hello & Welcome Second paragraph");
    }

    #[test]
    fn truncated_office_zip_is_skipped_not_panicked() {
        // `office.rs` indexes raw bytes while walking the ZIP directory, so a
        // cut-off header must land in the guard rather than index out of bounds.
        let mut zip_bytes = b"PK\x03\x04".to_vec();
        zip_bytes.extend_from_slice(&[0u8, 1, 2, 3, 4]);
        let outcome = extract(Path::new("broken.docx"), &zip_bytes);
        assert!(outcome.skip().is_some(), "got {outcome:?}");
    }

    fn build_stored_zip(name: &str, data: &[u8], comment: &[u8]) -> Vec<u8> {
        let name = name.as_bytes();
        let mut out = Vec::new();
        let local_off = 0u32;
        out.extend_from_slice(b"PK\x03\x04");
        out.extend_from_slice(&20u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // stored
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(name.len() as u16).to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(name);
        out.extend_from_slice(data);
        let cd_offset = out.len() as u32;
        out.extend_from_slice(b"PK\x01\x02");
        out.extend_from_slice(&20u16.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(name.len() as u16).to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&local_off.to_le_bytes());
        out.extend_from_slice(name);
        let cd_size = (out.len() as u32) - cd_offset;
        out.extend_from_slice(b"PK\x05\x06");
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&cd_size.to_le_bytes());
        out.extend_from_slice(&cd_offset.to_le_bytes());
        out.extend_from_slice(&(comment.len() as u16).to_le_bytes());
        out.extend_from_slice(comment);
        out
    }

    #[test]
    fn docx_eocd_jump_extracts_from_central_directory() {
        let xml = b"<w:document><w:body><w:p><w:r><w:t>Jumped from EOF</w:t></w:r></w:p></w:body></w:document>";
        let zip_bytes = build_stored_zip("word/document.xml", xml, b"trailing comment");
        let ExtractOutcome::Extracted(doc) = extract(Path::new("jump.docx"), &zip_bytes) else {
            panic!("expected extraction");
        };
        assert_eq!(doc.pages[0], "Jumped from EOF");
        // A cut-off trailing comment loses the exact EOCD match; extraction
        // falls back to local headers without panicking.
        let truncated = &zip_bytes[..zip_bytes.len() - 4];
        assert!(matches!(
            extract(Path::new("cut.docx"), truncated),
            ExtractOutcome::Extracted(_)
        ));
    }

    #[test]
    fn guard_turns_a_panic_into_data() {
        // The mechanism every parser call relies on: a panicking parser becomes
        // a `Skipped` outcome with its message, instead of unwinding the
        // indexing thread. (The default panic hook still prints; suppressing it
        // globally would race with the other indexing threads.)
        let caught = guarded(|| -> Result<(), String> { panic!("upstream exploded") });
        let Guarded::Panicked(detail) = caught else {
            panic!("a panic must never escape the guard");
        };
        assert!(
            detail.contains("upstream exploded"),
            "panic message should survive for the log line, got {detail:?}"
        );
    }
}
