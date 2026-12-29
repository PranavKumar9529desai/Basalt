//! Binary frames v5 for the direct renderer ↔ core transport (ADR-0153).
//!
//! 32-byte little-endian header:
//! - `0..4`:   magic (`0x54534142`, `"BAST"`)
//! - `4`:      version (`5`) — v4 and any other version are rejected
//! - `5`:      kind (`1=Request`, `2=Response`, `3=Error`, `4=Event`)
//! - `6`:      flags (`bit 0 = HAS_BINARY`, `bit 1 = HAS_JSON`)
//! - `7`:      reserved (`0`)
//! - `8..12`:  `request_id` (u32 LE; `0` for events)
//! - `12..16`: `core_instance_id` (u32 LE)
//! - `16..20`: `vault_epoch` (u32 LE)
//! - `20..24`: `json_len` (u32 LE)
//! - `24..28`: `binary_len` (u32 LE)
//! - `28..32`: reserved2 (`0`)
//!
//! Payload follows immediately: `json_len` UTF-8 JSON bytes, then
//! `binary_len` raw binary bytes.

use basalt_types::CodedError;
use serde::Serialize;
use serde_json::value::RawValue;
use serde_json::{Map, Value};

use super::error_code::{error_code_str, FRAME_ERROR_INVALID_FRAME};

pub const DIRECT_FRAME_MAGIC: u32 = 0x5453_4142;
pub const DIRECT_FRAME_VERSION: u8 = 5;
pub const DIRECT_FRAME_HEADER_BYTES: usize = 32;

/// Flag bit: a raw byte section follows the JSON section (may be 0 bytes for empty uploads).
pub const DIRECT_FRAME_HAS_BINARY: u8 = 1;
/// Flag bit: a non-empty JSON section follows the header.
pub const DIRECT_FRAME_HAS_JSON: u8 = 2;
pub const DIRECT_FRAME_KNOWN_FLAGS: u8 = DIRECT_FRAME_HAS_BINARY | DIRECT_FRAME_HAS_JSON;

pub const DIRECT_FRAME_MAX_JSON_BYTES: usize = 16 * 1024 * 1024;
pub const DIRECT_FRAME_MAX_BINARY_BYTES: usize = 64 * 1024 * 1024;

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DirectFrameKind {
    Request = 1,
    Response = 2,
    Error = 3,
    Event = 4,
}

impl DirectFrameKind {
    #[must_use]
    pub const fn try_from_u8(value: u8) -> Option<Self> {
        match value {
            1 => Some(Self::Request),
            2 => Some(Self::Response),
            3 => Some(Self::Error),
            4 => Some(Self::Event),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct FrameIdentity {
    pub request_id: u32,
    pub core_instance_id: u32,
    pub vault_epoch: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FrameLimits {
    pub max_json_bytes: usize,
    pub max_binary_bytes: usize,
}

impl FrameLimits {
    pub const DEFAULT: Self = Self {
        max_json_bytes: DIRECT_FRAME_MAX_JSON_BYTES,
        max_binary_bytes: DIRECT_FRAME_MAX_BINARY_BYTES,
    };
}

impl Default for FrameLimits {
    fn default() -> Self {
        Self::DEFAULT
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodedFrame<'a> {
    pub kind: DirectFrameKind,
    pub flags: u8,
    pub identity: FrameIdentity,
    pub json: Option<&'a [u8]>,
    pub binary: &'a [u8],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FrameDecodeError {
    pub identity: FrameIdentity,
    pub message: String,
}

#[derive(Debug)]
pub struct ParsedRequest {
    pub command: String,
    pub args: Box<RawValue>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FrameEncodeError {
    pub message: String,
}

impl std::fmt::Display for FrameEncodeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for FrameEncodeError {}

fn check_payload_limits(
    json_len: usize,
    binary_len: usize,
    limits: FrameLimits,
) -> Result<(), FrameEncodeError> {
    if json_len > limits.max_json_bytes {
        return Err(FrameEncodeError {
            message: format!(
                "JSON payload exceeds limit: {json_len} > {}",
                limits.max_json_bytes
            ),
        });
    }
    if binary_len > limits.max_binary_bytes {
        return Err(FrameEncodeError {
            message: format!(
                "binary payload exceeds limit: {binary_len} > {}",
                limits.max_binary_bytes
            ),
        });
    }
    let json_end = DIRECT_FRAME_HEADER_BYTES
        .checked_add(json_len)
        .ok_or_else(|| FrameEncodeError {
            message: "direct frame length overflow".to_string(),
        })?;
    let total = json_end.checked_add(binary_len).ok_or_else(|| FrameEncodeError {
        message: "direct frame length overflow".to_string(),
    })?;
    if u32::try_from(total).is_err() {
        return Err(FrameEncodeError {
            message: "direct frame length overflow".to_string(),
        });
    }
    Ok(())
}

struct BoundedJsonWriter<'a> {
    buf: &'a mut Vec<u8>,
    base: usize,
    max_len: usize,
    exceeded: bool,
}

impl std::io::Write for BoundedJsonWriter<'_> {
    fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
        let current = self.buf.len().saturating_sub(self.base);
        if current.saturating_add(data.len()) > self.max_len {
            self.exceeded = true;
            return Err(std::io::Error::other(
                "JSON payload exceeds direct frame limit",
            ));
        }
        self.buf.extend_from_slice(data);
        Ok(data.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[derive(Serialize)]
struct WireErrorPayload<'a> {
    code: &'a str,
    message: &'a str,
}

#[derive(Serialize)]
struct WireEventPayload<'a, S: ?Sized> {
    event: &'a str,
    payload: &'a S,
}

fn read_u32_le(bytes: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes([
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
    ])
}

fn write_header(
    buf: &mut [u8],
    kind: DirectFrameKind,
    flags: u8,
    identity: FrameIdentity,
    json_len: usize,
    binary_len: usize,
) {
    debug_assert!(buf.len() >= DIRECT_FRAME_HEADER_BYTES);
    buf[0..4].copy_from_slice(&DIRECT_FRAME_MAGIC.to_le_bytes());
    buf[4] = DIRECT_FRAME_VERSION;
    buf[5] = kind as u8;
    buf[6] = flags;
    buf[7] = 0;
    buf[8..12].copy_from_slice(&identity.request_id.to_le_bytes());
    buf[12..16].copy_from_slice(&identity.core_instance_id.to_le_bytes());
    buf[16..20].copy_from_slice(&identity.vault_epoch.to_le_bytes());
    buf[20..24].copy_from_slice(&(json_len as u32).to_le_bytes());
    buf[24..28].copy_from_slice(&(binary_len as u32).to_le_bytes());
    buf[28..32].copy_from_slice(&0u32.to_le_bytes());
}

/// Best-effort identity salvage for replying to undecodable frames.
#[must_use]
pub fn salvage_frame_identity(input: &[u8]) -> FrameIdentity {
    if input.len() < DIRECT_FRAME_HEADER_BYTES {
        return FrameIdentity::default();
    }
    if read_u32_le(input, 0) != DIRECT_FRAME_MAGIC {
        return FrameIdentity::default();
    }
    FrameIdentity {
        request_id: read_u32_le(input, 8),
        core_instance_id: read_u32_le(input, 12),
        vault_epoch: read_u32_le(input, 16),
    }
}

pub fn decode_frame<'a>(input: &'a [u8]) -> Result<DecodedFrame<'a>, FrameDecodeError> {
    decode_frame_with_limits(input, FrameLimits::DEFAULT)
}

pub fn decode_frame_with_limits<'a>(
    input: &'a [u8],
    limits: FrameLimits,
) -> Result<DecodedFrame<'a>, FrameDecodeError> {
    let identity = salvage_frame_identity(input);
    let fail = |message: String| FrameDecodeError { identity, message };

    if input.len() < DIRECT_FRAME_HEADER_BYTES {
        return Err(fail(format!(
            "direct frame too short: {} bytes",
            input.len()
        )));
    }
    if read_u32_le(input, 0) != DIRECT_FRAME_MAGIC {
        return Err(fail("bad direct frame magic".to_string()));
    }
    let version = input[4];
    if version != DIRECT_FRAME_VERSION {
        return Err(fail(format!("unsupported direct frame version: {version}")));
    }
    let Some(kind) = DirectFrameKind::try_from_u8(input[5]) else {
        return Err(fail(format!("invalid direct frame kind: {}", input[5])));
    };
    let flags = input[6];
    if (flags & !DIRECT_FRAME_KNOWN_FLAGS) != 0 {
        return Err(fail(format!("unknown direct frame flags: {flags}")));
    }
    if input[7] != 0 || read_u32_le(input, 28) != 0 {
        return Err(fail("non-zero reserved header bytes".to_string()));
    }

    let json_len = read_u32_le(input, 20) as usize;
    let binary_len = read_u32_le(input, 24) as usize;

    if json_len > limits.max_json_bytes {
        return Err(fail(format!(
            "JSON payload exceeds limit: {json_len} > {}",
            limits.max_json_bytes
        )));
    }
    if binary_len > limits.max_binary_bytes {
        return Err(fail(format!(
            "binary payload exceeds limit: {binary_len} > {}",
            limits.max_binary_bytes
        )));
    }

    let has_json = (flags & DIRECT_FRAME_HAS_JSON) != 0;
    let has_binary = (flags & DIRECT_FRAME_HAS_BINARY) != 0;
    if json_len > 0 && !has_json {
        return Err(fail("JSON length set without HAS_JSON flag".to_string()));
    }
    if json_len == 0 && has_json {
        return Err(fail("HAS_JSON flag set with empty JSON length".to_string()));
    }
    if binary_len > 0 && !has_binary {
        return Err(fail(
            "binary length set without HAS_BINARY flag".to_string(),
        ));
    }

    let json_end = DIRECT_FRAME_HEADER_BYTES
        .checked_add(json_len)
        .ok_or_else(|| fail("direct frame length overflow".to_string()))?;
    let total = json_end
        .checked_add(binary_len)
        .ok_or_else(|| fail("direct frame length overflow".to_string()))?;
    if total != input.len() {
        return Err(fail(format!(
            "direct frame length mismatch: expected {total} bytes, got {}",
            input.len()
        )));
    }

    let json = (json_len > 0).then_some(&input[DIRECT_FRAME_HEADER_BYTES..json_end]);
    let binary = &input[json_end..total];

    Ok(DecodedFrame {
        kind,
        flags,
        identity,
        json,
        binary,
    })
}

#[derive(serde::Deserialize)]
struct RawRequestEnvelope {
    command: String,
    #[serde(default)]
    args: Option<Box<RawValue>>,
}

fn empty_raw_args() -> Box<RawValue> {
    serde_json::value::to_raw_value(&Map::new()).expect("empty object serializes as raw JSON")
}

/// Parse one request frame's JSON envelope once, keeping `args` as a raw JSON
/// slice for direct typed deserialization by the endpoint handler.
pub fn parse_request_payload(frame: &DecodedFrame<'_>) -> Result<ParsedRequest, FrameDecodeError> {
    let fail = |message: &str| FrameDecodeError {
        identity: frame.identity,
        message: message.to_string(),
    };
    if frame.kind != DirectFrameKind::Request {
        return Err(FrameDecodeError {
            identity: frame.identity,
            message: format!("not a request frame: kind {}", frame.kind as u8),
        });
    }
    let Some(json_bytes) = frame.json else {
        return Err(fail("malformed direct request: missing JSON body"));
    };
    let text =
        std::str::from_utf8(json_bytes).map_err(|_| fail("direct frame JSON invalid UTF-8"))?;
    let parsed: RawRequestEnvelope = serde_json::from_str(text)
        .map_err(|_| fail("malformed direct request: expected JSON object"))?;
    let args = match parsed.args {
        None => empty_raw_args(),
        Some(raw) => {
            if !raw.get().trim_start().starts_with('{') {
                return Err(fail("malformed direct request: args must be an object"));
            }
            raw
        }
    };
    Ok(ParsedRequest {
        command: parsed.command,
        args,
    })
}

/// Checked frame encoder: validates both payload limits before allocating.
pub fn encode_frame_with_limits(
    kind: DirectFrameKind,
    identity: FrameIdentity,
    json: Option<&[u8]>,
    binary: Option<&[u8]>,
    limits: FrameLimits,
) -> Result<Vec<u8>, FrameEncodeError> {
    let json_bytes = json.unwrap_or(&[]);
    let binary_bytes = binary.unwrap_or(&[]);
    check_payload_limits(json_bytes.len(), binary_bytes.len(), limits)?;
    let mut flags = 0u8;
    if !json_bytes.is_empty() {
        flags |= DIRECT_FRAME_HAS_JSON;
    }
    if binary.is_some() {
        flags |= DIRECT_FRAME_HAS_BINARY;
    }
    let total = DIRECT_FRAME_HEADER_BYTES + json_bytes.len() + binary_bytes.len();
    let mut buf = vec![0u8; total];
    write_header(
        &mut buf,
        kind,
        flags,
        identity,
        json_bytes.len(),
        binary_bytes.len(),
    );
    let json_end = DIRECT_FRAME_HEADER_BYTES + json_bytes.len();
    if !json_bytes.is_empty() {
        buf[DIRECT_FRAME_HEADER_BYTES..json_end].copy_from_slice(json_bytes);
    }
    if !binary_bytes.is_empty() {
        buf[json_end..].copy_from_slice(binary_bytes);
    }
    Ok(buf)
}

#[must_use]
pub fn encode_frame(
    kind: DirectFrameKind,
    identity: FrameIdentity,
    json: Option<&[u8]>,
    binary: Option<&[u8]>,
) -> Vec<u8> {
    match encode_frame_with_limits(kind, identity, json, binary, FrameLimits::DEFAULT) {
        Ok(frame) => frame,
        Err(error) => {
            encode_limit_error_frame(identity, FRAME_ERROR_INVALID_FRAME, &error.message)
        }
    }
}

fn encode_json_frame_with_limits<T: Serialize>(
    kind: DirectFrameKind,
    identity: FrameIdentity,
    value: &T,
    binary: Option<&[u8]>,
    limits: FrameLimits,
) -> Result<Vec<u8>, FrameEncodeError> {
    let binary_bytes = binary.unwrap_or(&[]);
    // Pre-encode check: reject an oversized binary section before allocating
    // the frame buffer or serializing the JSON envelope.
    check_payload_limits(0, binary_bytes.len(), limits)?;
    let reserve =
        DIRECT_FRAME_HEADER_BYTES + 128.min(limits.max_json_bytes) + binary_bytes.len();
    let mut buf = Vec::with_capacity(reserve);
    buf.resize(DIRECT_FRAME_HEADER_BYTES, 0);
    let mut writer = BoundedJsonWriter {
        buf: &mut buf,
        base: DIRECT_FRAME_HEADER_BYTES,
        max_len: limits.max_json_bytes,
        exceeded: false,
    };
    if serde_json::to_writer(&mut writer, value).is_err() {
        if writer.exceeded {
            return Err(FrameEncodeError {
                message: format!(
                    "JSON payload exceeds limit: > {}",
                    limits.max_json_bytes
                ),
            });
        }
        return Ok(encode_error_frame(
            identity,
            error_code_str(basalt_types::ErrorCode::Internal),
            "failed to serialize direct frame payload",
        ));
    }
    let json_len = buf.len() - DIRECT_FRAME_HEADER_BYTES;
    // Post-encode check: defense in depth for the serialized envelope.
    check_payload_limits(json_len, binary_bytes.len(), limits)?;
    let mut flags = DIRECT_FRAME_HAS_JSON;
    if binary.is_some() {
        flags |= DIRECT_FRAME_HAS_BINARY;
    }
    if !binary_bytes.is_empty() {
        buf.extend_from_slice(binary_bytes);
    }
    write_header(
        &mut buf,
        kind,
        flags,
        identity,
        json_len,
        binary_bytes.len(),
    );
    Ok(buf)
}

/// Serialize a typed response payload directly into a pre-sized v5 frame
/// buffer with zero intermediate `serde_json::Value` DOM.
pub fn encode_json_payload_frame_with_limits(
    kind: DirectFrameKind,
    identity: FrameIdentity,
    payload: super::contract::JsonPayload,
    binary: Option<&[u8]>,
    limits: FrameLimits,
) -> Result<Vec<u8>, FrameEncodeError> {
    let binary_bytes = binary.unwrap_or(&[]);
    check_payload_limits(0, binary_bytes.len(), limits)?;
    let reserve = DIRECT_FRAME_HEADER_BYTES
        .saturating_add(payload.reserve().min(limits.max_json_bytes))
        .saturating_add(binary_bytes.len());
    let mut buf = Vec::with_capacity(reserve);
    buf.resize(DIRECT_FRAME_HEADER_BYTES, 0);
    let mut writer = BoundedJsonWriter {
        buf: &mut buf,
        base: DIRECT_FRAME_HEADER_BYTES,
        max_len: limits.max_json_bytes,
        exceeded: false,
    };
    if payload.write_into(&mut writer).is_err() {
        if writer.exceeded {
            return Err(FrameEncodeError {
                message: format!(
                    "JSON payload exceeds limit: > {}",
                    limits.max_json_bytes
                ),
            });
        }
        return Ok(encode_error_frame(
            identity,
            error_code_str(basalt_types::ErrorCode::Internal),
            "failed to serialize direct frame payload",
        ));
    }
    let json_len = buf.len() - DIRECT_FRAME_HEADER_BYTES;
    check_payload_limits(json_len, binary_bytes.len(), limits)?;
    let mut flags = DIRECT_FRAME_HAS_JSON;
    if binary.is_some() {
        flags |= DIRECT_FRAME_HAS_BINARY;
    }
    if !binary_bytes.is_empty() {
        buf.extend_from_slice(binary_bytes);
    }
    write_header(
        &mut buf,
        kind,
        flags,
        identity,
        json_len,
        binary_bytes.len(),
    );
    Ok(buf)
}

fn encode_json_frame<T: Serialize>(
    kind: DirectFrameKind,
    identity: FrameIdentity,
    value: &T,
    binary: Option<&[u8]>,
) -> Vec<u8> {
    match encode_json_frame_with_limits(kind, identity, value, binary, FrameLimits::DEFAULT) {
        Ok(frame) => frame,
        Err(error) => {
            encode_limit_error_frame(identity, FRAME_ERROR_INVALID_FRAME, &error.message)
        }
    }
}

fn encode_limit_error_frame(identity: FrameIdentity, code: &str, message: &str) -> Vec<u8> {
    let short: String = message.chars().take(512).collect();
    match encode_json_frame_with_limits(
        DirectFrameKind::Error,
        identity,
        &WireErrorPayload {
            code,
            message: &short,
        },
        None,
        FrameLimits::DEFAULT,
    ) {
        Ok(frame) => frame,
        Err(_) => {
            // The fixed fallback is far below every frame limit.
            encode_json_frame_with_limits(
                DirectFrameKind::Error,
                identity,
                &WireErrorPayload {
                    code: FRAME_ERROR_INVALID_FRAME,
                    message: "direct frame exceeds payload limit",
                },
                None,
                FrameLimits::DEFAULT,
            )
            .expect("tiny fallback error frame fits default limits")
        }
    }
}

#[must_use]
pub fn encode_json_response(identity: FrameIdentity, value: &Value) -> Vec<u8> {
    encode_json_frame(DirectFrameKind::Response, identity, value, None)
}

pub fn encode_json_response_with_limits(
    identity: FrameIdentity,
    value: &Value,
    limits: FrameLimits,
) -> Result<Vec<u8>, FrameEncodeError> {
    encode_json_frame_with_limits(DirectFrameKind::Response, identity, value, None, limits)
}

#[must_use]
pub fn encode_binary_response(identity: FrameIdentity, binary: &[u8]) -> Vec<u8> {
    encode_frame(DirectFrameKind::Response, identity, None, Some(binary))
}

pub fn encode_binary_response_with_limits(
    identity: FrameIdentity,
    binary: &[u8],
    limits: FrameLimits,
) -> Result<Vec<u8>, FrameEncodeError> {
    encode_frame_with_limits(DirectFrameKind::Response, identity, None, Some(binary), limits)
}

#[must_use]
pub fn encode_binary_body_response(
    identity: FrameIdentity,
    metadata: &Value,
    binary: &[u8],
) -> Vec<u8> {
    encode_json_frame(DirectFrameKind::Response, identity, metadata, Some(binary))
}

pub fn encode_binary_body_response_with_limits(
    identity: FrameIdentity,
    metadata: &Value,
    binary: &[u8],
    limits: FrameLimits,
) -> Result<Vec<u8>, FrameEncodeError> {
    encode_json_frame_with_limits(
        DirectFrameKind::Response,
        identity,
        metadata,
        Some(binary),
        limits,
    )
}

#[must_use]
pub fn encode_error_frame(identity: FrameIdentity, code: &str, message: &str) -> Vec<u8> {
    match encode_error_frame_with_limits(identity, code, message, FrameLimits::DEFAULT) {
        Ok(frame) => frame,
        Err(_) => encode_limit_error_frame(identity, FRAME_ERROR_INVALID_FRAME, message),
    }
}

pub fn encode_error_frame_with_limits(
    identity: FrameIdentity,
    code: &str,
    message: &str,
    limits: FrameLimits,
) -> Result<Vec<u8>, FrameEncodeError> {
    encode_json_frame_with_limits(
        DirectFrameKind::Error,
        identity,
        &WireErrorPayload { code, message },
        None,
        limits,
    )
}

#[must_use]
pub fn encode_coded_error_frame(identity: FrameIdentity, error: &CodedError) -> Vec<u8> {
    encode_error_frame(identity, error_code_str(error.code), &error.message)
}

pub fn encode_coded_error_frame_with_limits(
    identity: FrameIdentity,
    error: &CodedError,
    limits: FrameLimits,
) -> Result<Vec<u8>, FrameEncodeError> {
    encode_error_frame_with_limits(
        identity,
        error_code_str(error.code),
        &error.message,
        limits,
    )
}

#[must_use]
pub fn encode_event_frame<S: Serialize + ?Sized>(
    core_instance_id: u32,
    vault_epoch: u32,
    event: &str,
    payload: &S,
) -> Vec<u8> {
    match encode_event_frame_with_limits(
        core_instance_id,
        vault_epoch,
        event,
        payload,
        FrameLimits::DEFAULT,
    ) {
        Ok(frame) => frame,
        Err(error) => encode_limit_error_frame(
            FrameIdentity {
                request_id: 0,
                core_instance_id,
                vault_epoch,
            },
            FRAME_ERROR_INVALID_FRAME,
            &error.message,
        ),
    }
}

pub fn encode_event_frame_with_limits<S: Serialize + ?Sized>(
    core_instance_id: u32,
    vault_epoch: u32,
    event: &str,
    payload: &S,
    limits: FrameLimits,
) -> Result<Vec<u8>, FrameEncodeError> {
    let identity = FrameIdentity {
        request_id: 0,
        core_instance_id,
        vault_epoch,
    };
    encode_json_frame_with_limits(
        DirectFrameKind::Event,
        identity,
        &WireEventPayload { event, payload },
        None,
        limits,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req_bytes(identity: FrameIdentity, body: &Value, binary: Option<&[u8]>) -> Vec<u8> {
        let json = serde_json::to_vec(body).unwrap();
        encode_frame(DirectFrameKind::Request, identity, Some(&json), binary)
    }

    #[test]
    fn header_layout_matches_v5_specification() {
        let id = FrameIdentity {
            request_id: 0x0102_0304,
            core_instance_id: 0x1112_1314,
            vault_epoch: 0x2122_2324,
        };
        let frame = encode_frame(
            DirectFrameKind::Request,
            id,
            Some(br#"{"command":"boot"}"#),
            Some(&[0xaa, 0xbb]),
        );
        assert_eq!(frame.len(), 32 + 18 + 2);
        assert_eq!(&frame[0..4], b"BAST");
        assert_eq!(frame[4], 5);
        assert_eq!(frame[5], DirectFrameKind::Request as u8);
        assert_eq!(frame[6], DIRECT_FRAME_HAS_BINARY | DIRECT_FRAME_HAS_JSON);
        assert_eq!(frame[7], 0);
        assert_eq!(read_u32_le(&frame, 8), 0x0102_0304);
        assert_eq!(read_u32_le(&frame, 12), 0x1112_1314);
        assert_eq!(read_u32_le(&frame, 16), 0x2122_2324);
        assert_eq!(read_u32_le(&frame, 20), 18);
        assert_eq!(read_u32_le(&frame, 24), 2);
        assert_eq!(read_u32_le(&frame, 28), 0);
    }

    #[test]
    fn round_trips_json_binary_binary_body_and_event_frames() {
        let id = FrameIdentity {
            request_id: 42,
            core_instance_id: 7,
            vault_epoch: 9,
        };

        let json_reply = encode_json_response(id, &serde_json::json!({ "ok": 1 }));
        let decoded = decode_frame(&json_reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        assert_eq!(decoded.flags, DIRECT_FRAME_HAS_JSON);
        assert_eq!(decoded.identity, id);
        assert_eq!(decoded.json, Some(br#"{"ok":1}"#.as_slice()));
        assert!(decoded.binary.is_empty());

        let bin_reply = encode_binary_response(id, &[1, 2, 3, 4]);
        let decoded = decode_frame(&bin_reply).unwrap();
        assert_eq!(decoded.flags, DIRECT_FRAME_HAS_BINARY);
        assert_eq!(decoded.json, None);
        assert_eq!(decoded.binary, &[1, 2, 3, 4]);

        let body_reply =
            encode_binary_body_response(id, &serde_json::json!({ "rev": "r1" }), b"# Hello\n");
        let decoded = decode_frame(&body_reply).unwrap();
        assert_eq!(
            decoded.flags,
            DIRECT_FRAME_HAS_JSON | DIRECT_FRAME_HAS_BINARY
        );
        assert_eq!(decoded.json, Some(br#"{"rev":"r1"}"#.as_slice()));
        assert_eq!(decoded.binary, b"# Hello\n");

        let ev = encode_event_frame(
            7,
            9,
            "vault::stage",
            &serde_json::json!({ "stage": "ready" }),
        );
        let decoded = decode_frame(&ev).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Event);
        assert_eq!(decoded.identity.request_id, 0);
        assert_eq!(decoded.identity.core_instance_id, 7);
        assert_eq!(decoded.identity.vault_epoch, 9);
    }

    #[test]
    fn rejects_v4_and_malformed_headers() {
        let id = FrameIdentity {
            request_id: 17,
            core_instance_id: 3,
            vault_epoch: 5,
        };
        assert!(decode_frame(&[1, 2, 3]).is_err());

        let mut v4 = req_bytes(id, &serde_json::json!({ "command": "boot" }), None);
        v4[4] = 4;
        let err = decode_frame(&v4).unwrap_err();
        assert_eq!(err.identity, id);
        assert!(err.message.contains("version"), "{}", err.message);

        let mut bad_magic = req_bytes(id, &serde_json::json!({ "command": "boot" }), None);
        bad_magic[0] = 0;
        let err = decode_frame(&bad_magic).unwrap_err();
        assert_eq!(err.identity, FrameIdentity::default());

        let mut bad_kind = req_bytes(id, &serde_json::json!({ "command": "boot" }), None);
        bad_kind[5] = 99;
        assert_eq!(decode_frame(&bad_kind).unwrap_err().identity, id);

        let mut bad_flags = req_bytes(id, &serde_json::json!({ "command": "boot" }), None);
        bad_flags[6] |= 0x80;
        assert_eq!(decode_frame(&bad_flags).unwrap_err().identity, id);

        let mut nonzero_reserved = req_bytes(id, &serde_json::json!({ "command": "boot" }), None);
        nonzero_reserved[7] = 1;
        assert!(decode_frame(&nonzero_reserved).is_err());

        let mut nonzero_reserved2 = req_bytes(id, &serde_json::json!({ "command": "boot" }), None);
        nonzero_reserved2[31] = 1;
        assert!(decode_frame(&nonzero_reserved2).is_err());

        let mut trailing = req_bytes(id, &serde_json::json!({ "command": "boot" }), None);
        trailing.push(0);
        assert!(decode_frame(&trailing).is_err());

        let mut truncated = req_bytes(id, &serde_json::json!({ "command": "boot" }), None);
        truncated.pop();
        assert!(decode_frame(&truncated).is_err());

        let mut missing_json_flag = req_bytes(id, &serde_json::json!({ "command": "boot" }), None);
        missing_json_flag[6] &= !DIRECT_FRAME_HAS_JSON;
        assert!(decode_frame(&missing_json_flag).is_err());

        let mut missing_bin_flag =
            req_bytes(id, &serde_json::json!({ "command": "boot" }), Some(&[1]));
        missing_bin_flag[6] &= !DIRECT_FRAME_HAS_BINARY;
        assert!(decode_frame(&missing_bin_flag).is_err());
    }

    #[test]
    fn allows_empty_binary_section_with_has_binary_flag() {
        let id = FrameIdentity {
            request_id: 5,
            core_instance_id: 2,
            vault_epoch: 1,
        };
        let frame = req_bytes(
            id,
            &serde_json::json!({ "command": "save_attachment_bytes" }),
            Some(&[]),
        );
        let decoded = decode_frame(&frame).unwrap();
        assert_eq!(
            decoded.flags,
            DIRECT_FRAME_HAS_JSON | DIRECT_FRAME_HAS_BINARY
        );
        assert!(decoded.binary.is_empty());
    }

    #[test]
    fn encoders_reject_oversized_payloads_before_building_frames() {
        let id = FrameIdentity {
            request_id: 13,
            core_instance_id: 4,
            vault_epoch: 6,
        };
        let limits = FrameLimits {
            max_json_bytes: 32,
            max_binary_bytes: 8,
        };

        let json_err = encode_json_response_with_limits(
            id,
            &serde_json::json!({ "value": "x".repeat(64) }),
            limits,
        )
        .unwrap_err();
        assert!(
            json_err.message.contains("JSON payload exceeds limit"),
            "{}",
            json_err.message
        );

        let metadata_err = encode_binary_body_response_with_limits(
            id,
            &serde_json::json!({ "value": "x".repeat(64) }),
            b"short",
            limits,
        )
        .unwrap_err();
        assert!(
            metadata_err.message.contains("JSON payload exceeds limit"),
            "{}",
            metadata_err.message
        );

        let binary_err = encode_binary_response_with_limits(id, &[0u8; 9], limits).unwrap_err();
        assert!(
            binary_err.message.contains("binary payload exceeds limit"),
            "{}",
            binary_err.message
        );

        let body_err = encode_binary_body_response_with_limits(
            id,
            &serde_json::json!({ "rev": "r1" }),
            &[0u8; 9],
            limits,
        )
        .unwrap_err();
        assert!(
            body_err.message.contains("binary payload exceeds limit"),
            "{}",
            body_err.message
        );

        let event_err = encode_event_frame_with_limits(
            4,
            6,
            "vault::stage",
            &serde_json::json!({ "value": "x".repeat(64) }),
            limits,
        )
        .unwrap_err();
        assert!(
            event_err.message.contains("JSON payload exceeds limit"),
            "{}",
            event_err.message
        );

        // A request frame built via the checked encoder rejects both sections
        // without producing an oversized allocation.
        let frame_err = encode_frame_with_limits(
            DirectFrameKind::Request,
            id,
            Some(&[b'x'; 33]),
            Some(&[0u8; 9]),
            limits,
        )
        .unwrap_err();
        assert!(frame_err.message.contains("JSON payload exceeds limit"));
    }

    #[test]
    fn rejects_payloads_exceeding_limits() {
        let id = FrameIdentity {
            request_id: 9,
            core_instance_id: 1,
            vault_epoch: 2,
        };
        let limits = FrameLimits {
            max_json_bytes: 16,
            max_binary_bytes: 8,
        };
        let big_json = req_bytes(
            id,
            &serde_json::json!({ "command": "very_long_command_name" }),
            None,
        );
        let err = decode_frame_with_limits(&big_json, limits).unwrap_err();
        assert_eq!(err.identity, id);
        assert!(err.message.contains("JSON payload exceeds limit"));

        let big_bin = req_bytes(id, &serde_json::json!({ "command": "x" }), Some(&[0u8; 9]));
        let err = decode_frame_with_limits(&big_bin, limits).unwrap_err();
        assert_eq!(err.identity, id);
        assert!(err.message.contains("binary payload exceeds limit"));
    }

    #[test]
    fn parses_request_and_rejects_invalid_payloads() {
        let id = FrameIdentity::default();
        let invalid_utf8 = encode_frame(DirectFrameKind::Request, id, Some(&[0xff, 0xfe]), None);
        let frame = decode_frame(&invalid_utf8).unwrap();
        assert!(parse_request_payload(&frame).is_err());

        let missing_cmd = req_bytes(id, &serde_json::json!({ "args": {} }), None);
        let frame = decode_frame(&missing_cmd).unwrap();
        assert!(parse_request_payload(&frame).is_err());

        let non_object_args = req_bytes(
            id,
            &serde_json::json!({ "command": "boot", "args": [1, 2] }),
            None,
        );
        let frame = decode_frame(&non_object_args).unwrap();
        assert!(parse_request_payload(&frame).is_err());

        let no_json = encode_frame(DirectFrameKind::Request, id, None, None);
        let frame = decode_frame(&no_json).unwrap();
        assert!(parse_request_payload(&frame).is_err());

        let non_request = encode_json_response(id, &serde_json::json!({}));
        let frame = decode_frame(&non_request).unwrap();
        assert!(parse_request_payload(&frame).is_err());
    }
}
