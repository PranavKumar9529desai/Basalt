//! Split a single line into its text and original terminator.
//!
//! Shared by byte-surgical editors (`basalt-bases` inline fields and
//! `basalt-paste` list repair) so CRLF versus LF handling stays identical.

/// Split `line` into its text and its original ending (`\r\n`, `\n`, or none).
#[must_use]
#[inline]
pub fn split_line_ending(line: &str) -> (&str, &str) {
    if let Some(text) = line.strip_suffix("\r\n") {
        (text, "\r\n")
    } else if let Some(text) = line.strip_suffix('\n') {
        (text, "\n")
    } else {
        (line, "")
    }
}

#[cfg(test)]
mod tests {
    use super::split_line_ending;

    #[test]
    fn splits_crlf_lf_and_unterminated_lines() {
        assert_eq!(split_line_ending("body\r\n"), ("body", "\r\n"));
        assert_eq!(split_line_ending("body\n"), ("body", "\n"));
        assert_eq!(split_line_ending("body"), ("body", ""));
    }
}
