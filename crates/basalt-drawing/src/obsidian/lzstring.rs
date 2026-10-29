// ---------------------------------------------------------------------------
// LZString `decompressFromBase64` — a faithful port of the reference
// implementation (pieroxy/lz-string), re-licensed here under this project's
// terms at the author's explicit request.
// ---------------------------------------------------------------------------

static B64_LUT: [i8; 256] = {
    let mut table = [-1i8; 256];
    let src = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
    let mut i = 0;
    while i < src.len() {
        table[src[i] as usize] = i as i8;
        i += 1;
    }
    table
};

#[inline(always)]
fn value_at(input: &[u8], index: usize) -> i64 {
    match input.get(index) {
        Some(&b) => B64_LUT[b as usize] as i64,
        None => -1,
    }
}

struct Base64BitReader<'a> {
    input: &'a [u8],
    val: i64,
    position: i64,
    index: usize,
}

impl<'a> Base64BitReader<'a> {
    #[inline(always)]
    fn new(input: &'a [u8]) -> Self {
        Self {
            input,
            val: value_at(input, 0),
            position: 32,
            index: 1,
        }
    }

    /// Read `n` bits from the stream (5 bits per base64 char).
    #[inline(always)]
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

#[derive(Clone, Copy)]
struct DictEntry {
    parent: Option<u32>,
    c: u16,
    first_char: u16,
    len: u32,
}

/// Build a single-char dictionary entry (literal 8/16-bit codes).
fn literal_entry(code: u16) -> DictEntry {
    DictEntry {
        parent: None,
        c: code,
        first_char: code,
        len: 1,
    }
}

#[inline(always)]
fn emit_entry(dict: &[DictEntry], mut idx: usize, out: &mut Vec<u16>) {
    let entry = dict[idx];
    let start = out.len();
    out.resize(start + entry.len as usize, 0);
    let mut cur = out.len() - 1;
    loop {
        let e = &dict[idx];
        out[cur] = e.c;
        match e.parent {
            Some(p) => {
                cur -= 1;
                idx = p as usize;
            }
            None => break,
        }
    }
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
    let mut dict: Vec<DictEntry> = Vec::with_capacity(4096);
    dict.push(DictEntry {
        parent: None,
        c: 0,
        first_char: 0,
        len: 1,
    });
    dict.push(DictEntry {
        parent: None,
        c: 1,
        first_char: 1,
        len: 1,
    });
    dict.push(DictEntry {
        parent: None,
        c: 2,
        first_char: 2,
        len: 1,
    });

    let mut enlarge_in = 4i64;
    let mut dict_size = 4i64;
    let mut num_bits = 3i64;
    let mut w_idx: usize;
    let mut result: Vec<u16> = Vec::with_capacity(input.len() * 2);

    // Initial code: 2 bits → 8-bit or 16-bit first character.
    let c: u16 = match reader.read(2) {
        0 => reader.read(8) as u16,
        1 => reader.read(16) as u16,
        _ => return Some(String::new()),
    };
    dict.push(DictEntry {
        parent: None,
        c,
        first_char: c,
        len: 1,
    });
    w_idx = 3;
    result.push(c);

    loop {
        if reader.index > length {
            return None;
        }

        let bits = reader.read(num_bits as u32);
        let c: i64 = if bits == 0 {
            let code = reader.read(8) as u16;
            dict.push(literal_entry(code));
            dict_size += 1;
            enlarge_in -= 1;
            dict_size - 1
        } else if bits == 1 {
            let code = reader.read(16) as u16;
            dict.push(literal_entry(code));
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

        let first_char: u16;
        if (c as usize) < dict.len() {
            emit_entry(&dict, c as usize, &mut result);
            first_char = dict[c as usize].first_char;
        } else if c as usize == dict_size as usize {
            // c === dictSize: entry is w + first code unit of w.
            let w_first = dict[w_idx].first_char;
            emit_entry(&dict, w_idx, &mut result);
            result.push(w_first);
            first_char = w_first;
        } else {
            return None;
        }

        let w_len = dict[w_idx].len;
        let w_first = dict[w_idx].first_char;
        dict.push(DictEntry {
            parent: Some(w_idx as u32),
            c: first_char,
            first_char: w_first,
            len: w_len + 1,
        });
        dict_size += 1;
        enlarge_in -= 1;
        w_idx = c as usize;
        if c as usize == (dict_size - 1) as usize {
            w_idx = dict.len() - 1;
        }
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
