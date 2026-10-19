/// A streaming dual-cursor for translating monotonic byte offsets to CodeMirror UTF-16 code units (ADR-034).
///
/// Pure ASCII spans advance 1:1 using SIMD `is_ascii()`. Non-ASCII spans advance using `char.len_utf16()`.
/// Stack-allocated, requiring zero heap allocations and having zero drift across astral codepoints,
/// emojis with ZWJ sequences, and combining diacritics.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct SpanCursor {
    pub byte_idx: usize,
    pub utf16_idx: usize,
}

impl SpanCursor {
    #[inline]
    pub const fn new() -> Self {
        Self {
            byte_idx: 0,
            utf16_idx: 0,
        }
    }

    /// Advances the cursor to `target_byte`, synchronizing `utf16_idx`.
    ///
    /// # Panics
    /// In debug mode, asserts that `target_byte >= self.byte_idx` and that `target_byte` is on a UTF-8 char boundary.
    #[inline]
    pub fn advance_to(&mut self, target_byte: usize, input: &str) {
        debug_assert!(
            target_byte >= self.byte_idx,
            "SpanCursor cannot move backwards: target_byte {target_byte} < byte_idx {}",
            self.byte_idx
        );
        if target_byte == self.byte_idx {
            return;
        }
        debug_assert!(
            input.is_char_boundary(target_byte),
            "target_byte {target_byte} is not a valid UTF-8 char boundary"
        );

        let delta = target_byte - self.byte_idx;
        let slice = &input.as_bytes()[self.byte_idx..target_byte];
        if slice.is_ascii() {
            self.byte_idx = target_byte;
            self.utf16_idx += delta;
        } else {
            let s = &input[self.byte_idx..target_byte];
            for c in s.chars() {
                self.utf16_idx += c.len_utf16();
            }
            self.byte_idx = target_byte;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_span_cursor_ascii() {
        let text = "Hello world! This is 100% pure ASCII.";
        let mut cursor = SpanCursor::new();
        cursor.advance_to(5, text);
        assert_eq!(cursor.utf16_idx, 5);
        cursor.advance_to(12, text);
        assert_eq!(cursor.utf16_idx, 12);
        cursor.advance_to(text.len(), text);
        assert_eq!(cursor.utf16_idx, text.len());
    }

    #[test]
    fn test_span_cursor_unicode() {
        // "👨‍👩‍👧‍👦" is 25 bytes in UTF-8, 11 code units in UTF-16
        // " " is 1 byte, 1 code unit
        // "日本語" is 9 bytes in UTF-8 (3 * 3), 3 code units in UTF-16
        let text = "👨‍👩‍👧‍👦 日本語";
        let mut cursor = SpanCursor::new();

        // Advance past emoji: 25 bytes -> 11 code units
        cursor.advance_to(25, text);
        assert_eq!(cursor.utf16_idx, 11);

        // Advance past space: 26 bytes -> 12 code units
        cursor.advance_to(26, text);
        assert_eq!(cursor.utf16_idx, 12);

        // Advance past Japanese: 35 bytes -> 15 code units
        cursor.advance_to(text.len(), text);
        assert_eq!(cursor.byte_idx, 35);
        assert_eq!(cursor.utf16_idx, 15);
    }
}
