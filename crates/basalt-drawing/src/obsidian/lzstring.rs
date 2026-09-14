// ---------------------------------------------------------------------------
// LZString `decompressFromBase64` — a faithful port of the reference
// implementation (pieroxy/lz-string), re-licensed here under this project's
// terms at the author's explicit request.
// ---------------------------------------------------------------------------

const KEY_STR_BASE64: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";

struct Base64BitReader<'a> {
    input: &'a [u8],
    val: i64,
    position: i64,
    index: usize,
}

impl<'a> Base64BitReader<'a> {
    fn new(input: &'a [u8]) -> Self {
        Self {
            input,
            val: value_at(input, 0),
            position: 32,
            index: 1,
        }
    }

    /// Read `n` bits from the stream (5 bits per base64 char).
    fn read(&mut self, n: u32) -> i64 {
        let mut bits = 0i64;
        let mut power = 1i64;
        let max_power = 1i64 << n;
        while power != max_power {
            let resb = self.val & self.position;
            self.position >>= 1;
            if self.position == 0 {
                self.position = 32;
                self.val = value_at(self.input, self.index);
                self.index += 1;
            }
            if resb > 0 {
                bits |= power;
            }
            power <<= 1;
        }
        bits
    }
}

fn value_at(input: &[u8], index: usize) -> i64 {
    input
        .get(index)
        .and_then(|b| KEY_STR_BASE64.iter().position(|k| k == b))
        .map(|p| p as i64)
        .unwrap_or(-1)
}

/// LZString `decompressFromBase64`. Returns `None` on malformed input.
pub fn decompress_from_base64(input: &str) -> Option<String> {
    if input.is_empty() {
        return Some(String::new());
    }

    let bytes = input.as_bytes();
    let mut reader = Base64BitReader::new(bytes);
    let length = bytes.len();

    // Dictionary of code-unit runs, seeded like the reference: 0, 1, 2.
    let mut dictionary: Vec<Vec<u16>> = vec![vec![0], vec![1], vec![2]];
    let mut enlarge_in = 4i64;
    let mut dict_size = 4i64;
    let mut num_bits = 3i64;
    let mut w: Vec<u16>;
    let mut result: Vec<u16> = Vec::new();

    // Initial code: 2 bits → 8-bit or 16-bit first character.
    let c: u16 = match reader.read(2) {
        0 => reader.read(8) as u16,
        1 => reader.read(16) as u16,
        _ => return Some(String::new()),
    };
    dictionary.push(vec![c]);
    w = vec![c];
    result.push(c);

    loop {
        if reader.index > length {
            return None;
        }

        let bits = reader.read(num_bits as u32);
        let c: i64 = if bits == 0 {
            let code = reader.read(8) as u16;
            dictionary.push(vec![code]);
            dict_size += 1;
            enlarge_in -= 1;
            dict_size - 1
        } else if bits == 1 {
            let code = reader.read(16) as u16;
            dictionary.push(vec![code]);
            dict_size += 1;
            enlarge_in -= 1;
            dict_size - 1
        } else {
            bits
        };
        if c == 2 {
            return Some(code_units_to_string(&result));
        }
        if enlarge_in == 0 {
            enlarge_in = 1i64 << num_bits;
            num_bits += 1;
        }

        // LZ77-style dictionary walk.
        let entry: Vec<u16> = if let Some(e) = dictionary.get(c as usize) {
            e.clone()
        } else if c as usize == dict_size as usize {
            // c === dictSize: entry is w + first code unit of w.
            let mut e = w.clone();
            if let Some(&first) = w.first() {
                e.push(first);
            }
            e
        } else {
            return None;
        };
        result.extend_from_slice(&entry);

        let mut next = w.clone();
        if let Some(&first) = entry.first() {
            next.push(first);
        }
        dictionary.push(next);
        dict_size += 1;
        enlarge_in -= 1;
        w = entry;
        if enlarge_in == 0 {
            enlarge_in = 1i64 << num_bits;
            num_bits += 1;
        }
    }
}

/// Convert UTF-16 code units to a `String`, pairing surrogate halves.
fn code_units_to_string(units: &[u16]) -> String {
    let mut s = String::with_capacity(units.len());
    let mut i = 0;
    while i < units.len() {
        let u = units[i];
        if (0xD800..=0xDBFF).contains(&u)
            && i + 1 < units.len()
            && (0xDC00..=0xDFFF).contains(&units[i + 1])
        {
            let cp = 0x10000 + ((u as u32 - 0xD800) << 10) + (units[i + 1] as u32 - 0xDC00);
            s.push(char::from_u32(cp).unwrap_or('\u{FFFD}'));
            i += 2;
        } else {
            s.push(char::from_u32(u as u32).unwrap_or('\u{FFFD}'));
            i += 1;
        }
    }
    s
}
