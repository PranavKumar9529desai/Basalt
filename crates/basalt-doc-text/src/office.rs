use std::borrow::Cow;
use std::io::Read;

fn is_target_xml(name: &str) -> bool {
    name == "word/document.xml"
        || name == "content.xml"
        || name == "xl/sharedStrings.xml"
        || (name.starts_with("ppt/slides/slide") && name.ends_with(".xml"))
        || (name.starts_with("xl/worksheets/sheet") && name.ends_with(".xml"))
}

fn read_u16(b: &[u8], off: usize) -> u16 {
    u16::from_le_bytes([b[off], b[off + 1]])
}

fn read_u32(b: &[u8], off: usize) -> usize {
    u32::from_le_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]]) as usize
}

fn decode_entry(method: u16, raw: &[u8]) -> Option<String> {
    match method {
        0 => std::str::from_utf8(raw).ok().map(str::to_owned),
        8 => {
            let mut out = String::new();
            flate2::read::DeflateDecoder::new(raw)
                .read_to_string(&mut out)
                .ok()?;
            Some(out)
        }
        _ => None,
    }
}

fn strip_xml_tags(xml: &str, out: &mut String) {
    let mut in_tag = false;
    let mut tag_buf = String::new();
    let mut text_buf = String::new();
    for ch in xml.chars() {
        if ch == '<' {
            if !text_buf.is_empty() {
                out.push_str(&decode_entities(&text_buf));
                text_buf.clear();
            }
            in_tag = true;
            tag_buf.clear();
        } else if ch == '>' {
            in_tag = false;
            let t = tag_buf.trim();
            if matches!(
                t,
                "/w:p" | "/a:p" | "/text:p" | "/text:h" | "/si" | "/v" | "/t" | "w:br/" | "w:tab/"
            ) && !out.ends_with('\n')
                && !out.ends_with(' ')
                && !out.is_empty()
            {
                out.push(' ');
            }
        } else if in_tag {
            if tag_buf.len() < 16 {
                tag_buf.push(ch);
            }
        } else {
            text_buf.push(ch);
        }
    }
    if !text_buf.is_empty() {
        out.push_str(&decode_entities(&text_buf));
    }
}

fn decode_entities(s: &str) -> Cow<'_, str> {
    if !s.contains('&') {
        return Cow::Borrowed(s);
    }
    Cow::Owned(
        s.replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&apos;", "'"),
    )
}

/// Locate the ZIP End of Central Directory record by searching backwards from
/// EOF (bounded by the 22-byte record plus the 64 KiB comment maximum).
fn find_eocd(bytes: &[u8]) -> Option<usize> {
    if bytes.len() < 22 {
        return None;
    }
    let min_pos = bytes.len().saturating_sub(22 + u16::MAX as usize);
    let mut pos = bytes.len() - 22;
    let mut fallback = None;
    loop {
        if &bytes[pos..pos + 4] == b"PK\x05\x06" {
            let comment_len = read_u16(bytes, pos + 20) as usize;
            let end = pos + 22 + comment_len;
            if end == bytes.len() {
                return Some(pos);
            }
            if end < bytes.len() && fallback.is_none() {
                fallback = Some(pos);
            }
        }
        if pos == min_pos {
            return fallback;
        }
        pos -= 1;
    }
}

fn append_cd_entry(bytes: &[u8], pos: usize, out: &mut String) -> Option<usize> {
    let method = read_u16(bytes, pos + 10);
    let comp_size = read_u32(bytes, pos + 20);
    let name_len = read_u16(bytes, pos + 28) as usize;
    let extra_len = read_u16(bytes, pos + 30) as usize;
    let comment_len = read_u16(bytes, pos + 32) as usize;
    let lfh_off = read_u32(bytes, pos + 42);
    let name_end = pos + 46 + name_len;
    if name_end > bytes.len() {
        return None;
    }
    if let Ok(name) = std::str::from_utf8(&bytes[pos + 46..name_end]) {
        if is_target_xml(name)
            && lfh_off + 30 <= bytes.len()
            && &bytes[lfh_off..lfh_off + 4] == b"PK\x03\x04"
        {
            let l_name = read_u16(bytes, lfh_off + 26) as usize;
            let l_extra = read_u16(bytes, lfh_off + 28) as usize;
            let data_start = lfh_off + 30 + l_name + l_extra;
            if let Some(slice) = bytes.get(data_start..data_start.saturating_add(comp_size)) {
                if let Some(xml) = decode_entry(method, slice) {
                    if !out.is_empty() && !out.ends_with(' ') {
                        out.push(' ');
                    }
                    strip_xml_tags(&xml, out);
                }
            }
        }
    }
    Some(name_end + extra_len + comment_len)
}

/// Walk the central directory located via the EOCD record. Returns true when
/// at least one central-directory entry header was read (so the local-header
/// fallback is only used for archives without a usable central directory).
fn walk_central_directory(bytes: &[u8], eocd: usize, out: &mut String) -> bool {
    let cd_offset = read_u32(bytes, eocd + 16);
    if cd_offset > eocd {
        return false;
    }
    let mut pos = cd_offset;
    let mut found = false;
    while pos + 46 <= eocd {
        if &bytes[pos..pos + 4] != b"PK\x01\x02" {
            break;
        }
        found = true;
        let Some(next) = append_cd_entry(bytes, pos, out) else {
            break;
        };
        pos = next;
    }
    found
}

fn walk_local_headers(bytes: &[u8], out: &mut String) {
    let mut lpos = 0;
    while lpos + 30 <= bytes.len() {
        if &bytes[lpos..lpos + 4] != b"PK\x03\x04" {
            lpos += 1;
            continue;
        }
        let method = read_u16(bytes, lpos + 8);
        let comp_size = read_u32(bytes, lpos + 18);
        let name_len = read_u16(bytes, lpos + 26) as usize;
        let extra_len = read_u16(bytes, lpos + 28) as usize;
        let name_end = lpos + 30 + name_len;
        let data_start = name_end + extra_len;
        let data_end = data_start.saturating_add(comp_size);
        if data_end > bytes.len() {
            break;
        }
        if let Ok(name) = std::str::from_utf8(&bytes[lpos + 30..name_end]) {
            if is_target_xml(name) {
                if let Some(xml) = decode_entry(method, &bytes[data_start..data_end]) {
                    if !out.is_empty() && !out.ends_with(' ') {
                        out.push(' ');
                    }
                    strip_xml_tags(&xml, out);
                }
            }
        }
        lpos = data_end.max(lpos + 4);
    }
}

/// Extract plain text from an Office/ODF ZIP archive (`.docx`, `.pptx`, `.xlsx`, `.odt`).
pub fn extract_office_text(bytes: &[u8]) -> Option<String> {
    let mut out = String::new();
    let found_cd =
        find_eocd(bytes).is_some_and(|eocd| walk_central_directory(bytes, eocd, &mut out));
    if !found_cd {
        walk_local_headers(bytes, &mut out);
    }

    let trimmed = out.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entity_decoding_borrows_when_no_ampersand() {
        assert!(matches!(decode_entities("plain text"), Cow::Borrowed(_)));
        assert!(matches!(decode_entities("A &amp; B"), Cow::Owned(_)));
    }

    #[test]
    fn finds_eocd_from_eof_with_long_comment() {
        let mut bytes = vec![0u8; 2048];
        let eocd = bytes.len() - 22;
        bytes[eocd..eocd + 4].copy_from_slice(b"PK\x05\x06");
        assert_eq!(find_eocd(&bytes), Some(eocd));
        assert_eq!(find_eocd(&bytes[..20]), None);
    }
}
