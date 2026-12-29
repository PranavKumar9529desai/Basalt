use std::collections::BTreeSet;
use std::path::Path;

use std::io::Write;
use std::sync::Arc;

use futures::future::BoxFuture;
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::value::RawValue;

pub use super::error_code::{
    coded_error_of, envelope_for, err_envelope, error_code_str, ok_envelope, validation_envelope,
    ALL_ERROR_CODES,
};
use basalt_types::{CodedError, ErrorCode};

/// Response framing shape declared in the endpoint manifest.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResponseKind {
    Json,
    BinaryBody,
}

type JsonWriter = Box<dyn FnOnce(&mut dyn Write) -> serde_json::Result<()> + Send>;

/// A typed response serialized directly into the frame buffer by the router.
///
/// Storing the typed value behind a serializer closure keeps the frame path
/// free of an intermediate `serde_json::Value` DOM: the closure runs
/// `serde_json::to_writer` straight into the bounded frame buffer.
pub struct JsonPayload {
    reserve: usize,
    writer: JsonWriter,
}

impl JsonPayload {
    #[must_use]
    pub fn new<T: Serialize + Send + 'static>(value: T) -> Self {
        Self::with_reserve(value, 256)
    }

    #[must_use]
    pub fn with_reserve<T: Serialize + Send + 'static>(value: T, reserve: usize) -> Self {
        Self {
            reserve,
            writer: Box::new(move |writer| serde_json::to_writer(writer, &value)),
        }
    }

    #[must_use]
    pub fn reserve(&self) -> usize {
        self.reserve
    }

    pub fn write_into(self, writer: &mut dyn Write) -> serde_json::Result<()> {
        (self.writer)(writer)
    }
}

impl std::fmt::Debug for JsonPayload {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("JsonPayload")
            .field("reserve", &self.reserve)
            .finish()
    }
}

/// Type-erased handler result before wire framing.
pub enum HandlerOutput {
    Json(JsonPayload),
    Binary(Arc<[u8]>),
    BinaryBody {
        metadata: JsonPayload,
        body: BinaryBodyBytes,
    },
}

impl HandlerOutput {
    #[must_use]
    pub fn json<T: Serialize + Send + 'static>(value: T) -> Self {
        Self::Json(JsonPayload::new(value))
    }

    #[must_use]
    pub fn json_text(text: String) -> Self {
        let reserve = text.len().saturating_add(16);
        Self::Json(JsonPayload::with_reserve(text, reserve))
    }
}

pub type Handler =
    for<'a> fn(&'a crate::AppState, &'a RawValue) -> BoxFuture<'a, Result<HandlerOutput, CodedError>>;

pub type BulkHandler = for<'a> fn(
    &'a crate::AppState,
    &'a RawValue,
) -> BoxFuture<'a, Result<std::sync::Arc<[u8]>, CodedError>>;

pub type ByteHandler = for<'a> fn(
    &'a crate::AppState,
    &'a RawValue,
    Vec<u8>,
) -> BoxFuture<'a, Result<HandlerOutput, CodedError>>;

/// Body bytes carried by a binary-body endpoint response. Keeping the cached
/// `Arc<str>` / owned `Vec<u8>` variant lets the router borrow the bytes while
/// encoding the frame instead of copying them into an intermediate
/// `Arc<[u8]>`.
#[derive(Debug, Clone)]
pub enum BinaryBodyBytes {
    SharedStr(std::sync::Arc<str>),
    SharedBytes(std::sync::Arc<[u8]>),
    Owned(Vec<u8>),
}

impl BinaryBodyBytes {
    #[must_use]
    pub fn as_bytes(&self) -> &[u8] {
        match self {
            Self::SharedStr(body) => body.as_bytes(),
            Self::SharedBytes(body) => body,
            Self::Owned(body) => body,
        }
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.as_bytes().len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.as_bytes().is_empty()
    }
}

impl AsRef<[u8]> for BinaryBodyBytes {
    fn as_ref(&self) -> &[u8] {
        self.as_bytes()
    }
}

impl From<std::sync::Arc<str>> for BinaryBodyBytes {
    fn from(body: std::sync::Arc<str>) -> Self {
        Self::SharedStr(body)
    }
}

impl From<std::sync::Arc<[u8]>> for BinaryBodyBytes {
    fn from(body: std::sync::Arc<[u8]>) -> Self {
        Self::SharedBytes(body)
    }
}

impl From<Vec<u8>> for BinaryBodyBytes {
    fn from(body: Vec<u8>) -> Self {
        Self::Owned(body)
    }
}

impl From<&[u8]> for BinaryBodyBytes {
    fn from(body: &[u8]) -> Self {
        Self::Owned(body.to_vec())
    }
}

pub type BinaryBodyResponse = (JsonPayload, BinaryBodyBytes);

pub type BinaryBodyHandler = for<'a> fn(
    &'a crate::AppState,
    &'a RawValue,
) -> BoxFuture<'a, Result<BinaryBodyResponse, CodedError>>;

pub struct EndpointSpec {
    pub name: &'static str,
    /// IO- or compute-heavy body: the router runs it on the blocking pool,
    /// never inline on an async worker (manifest audit, ADR-0140 decision 9).
    pub heavy: bool,
    pub response_kind: ResponseKind,
    pub handler: Handler,
    pub export_types: fn(&Path, &mut BTreeSet<String>) -> (String, String),
}

pub struct BulkEndpointSpec {
    pub name: &'static str,
    pub heavy: bool,
    pub handler: BulkHandler,
    pub export_types: fn(&Path, &mut BTreeSet<String>) -> String,
}

pub struct ByteEndpointSpec {
    pub name: &'static str,
    pub heavy: bool,
    pub handler: ByteHandler,
    pub export_types: fn(&Path, &mut BTreeSet<String>) -> (String, String),
}

pub struct BinaryBodyEndpointSpec {
    pub name: &'static str,
    pub heavy: bool,
    pub handler: BinaryBodyHandler,
    pub export_types: fn(&Path, &mut BTreeSet<String>) -> (String, String),
}

/// Deserialize typed command args directly from the raw request JSON slice.
pub fn parse_args<T: DeserializeOwned>(raw: &RawValue) -> Result<T, CodedError> {
    crate::commands::args::parse_raw(raw).map_err(|error| CodedError {
        code: ErrorCode::Validation,
        message: error.to_string(),
    })
}

#[cfg(test)]
pub(crate) fn test_json_value(output: HandlerOutput) -> serde_json::Value {
    match output {
        HandlerOutput::Json(payload) => {
            let mut bytes = Vec::with_capacity(payload.reserve());
            payload.write_into(&mut bytes).expect("serialize payload");
            serde_json::from_slice(&bytes).expect("decode payload")
        }
        _ => panic!("expected JSON handler output"),
    }
}

pub fn collect_type_exports<T: ts_rs::TS + 'static>(
    out_dir: &Path,
    imports: &mut BTreeSet<String>,
) {
    use ts_rs::TypeVisitor;
    struct DepExporter<'a> {
        out_dir: &'a Path,
        imports: &'a mut BTreeSet<String>,
    }
    impl<'a> TypeVisitor for DepExporter<'a> {
        fn visit<U: ts_rs::TS + 'static + ?Sized>(&mut self) {
            if U::output_path().is_some() {
                self.imports.insert(U::ident());
                U::export_all_to(self.out_dir).expect("ts-rs export_all_to failed");
            } else {
                U::visit_generics(self);
            }
        }
    }
    let mut visitor = DepExporter { out_dir, imports };
    visitor.visit::<T>();
}

fn format_interface_entries(entries: Vec<String>) -> String {
    let mut out = String::new();
    for entry in entries {
        out.push_str(&entry);
        out.push('\n');
    }
    out
}

pub fn emit_error_codes(generated_dir: &Path) {
    let mut out = String::from(
        "// Generated by `cargo test -p basalt-napi export_bindings`. Do not edit by hand.\n\n",
    );
    out.push_str("import type { ErrorCode } from \"./types/ErrorCode\";\n\n");
    out.push_str("export const ERROR_CODES = [\n");
    for &code in ALL_ERROR_CODES {
        out.push_str(&format!("  \"{}\",\n", error_code_str(code)));
    }
    out.push_str("] as const satisfies readonly ErrorCode[];\n\n");
    out.push_str(
        "export const ERROR_CODE_SET: ReadonlySet<ErrorCode> = new Set<ErrorCode>(ERROR_CODES);\n",
    );
    std::fs::write(generated_dir.join("error-codes.ts"), out).unwrap();
}

pub fn emit_core_contract(
    endpoints: &[EndpointSpec],
    bulk_endpoints: &[BulkEndpointSpec],
    generated_dir: &Path,
) {
    let types_dir = generated_dir.join("types");
    std::fs::create_dir_all(&types_dir).unwrap();

    let mut imports = BTreeSet::new();
    let mut core_entries = Vec::with_capacity(endpoints.len());
    for ep in endpoints {
        let (args_ts, res_ts) = (ep.export_types)(&types_dir, &mut imports);
        let res_ts = if res_ts == "null" {
            "void".to_string()
        } else {
            res_ts
        };
        core_entries.push(format!(
            "  {}: {{ args: {}; result: {} }};",
            ep.name, args_ts, res_ts
        ));
    }

    let mut bulk_entries = Vec::with_capacity(bulk_endpoints.len());
    for ep in bulk_endpoints {
        let args_ts = (ep.export_types)(&types_dir, &mut imports);
        bulk_entries.push(format!(
            "  {}: {{ args: {}; result: Uint8Array }};",
            ep.name, args_ts
        ));
    }

    let byte_endpoints = crate::ipc::manifest::BYTE_ENDPOINTS;
    let mut byte_entries = Vec::with_capacity(byte_endpoints.len());
    for ep in byte_endpoints {
        let (args_ts, res_ts) = (ep.export_types)(&types_dir, &mut imports);
        let res_ts = if res_ts == "null" {
            "void".to_string()
        } else {
            res_ts
        };
        byte_entries.push(format!(
            "  {}: {{ args: {}; result: {} }};",
            ep.name, args_ts, res_ts
        ));
    }

    let binary_body_endpoints = crate::ipc::manifest::BINARY_BODY_ENDPOINTS;
    let mut binary_body_entries = Vec::with_capacity(binary_body_endpoints.len());
    for ep in binary_body_endpoints {
        let (args_ts, res_ts) = (ep.export_types)(&types_dir, &mut imports);
        binary_body_entries.push(format!(
            "  {}: {{ args: {}; result: {} }};",
            ep.name, args_ts, res_ts
        ));
    }

    collect_type_exports::<ErrorCode>(&types_dir, &mut imports);
    collect_type_exports::<CodedError>(&types_dir, &mut imports);

    let mut out = String::from(
        "// Generated by `cargo test -p basalt-napi export_bindings`. Do not edit by hand.\n\n",
    );
    for name in &imports {
        out.push_str(&format!(
            "import type {{ {name} }} from \"./types/{name}\";\n"
        ));
    }
    if !imports.is_empty() {
        out.push('\n');
    }
    out.push_str("export interface CoreEndpoints {\n");
    out.push_str(&format_interface_entries(core_entries));
    out.push_str("}\n\nexport type QueryEndpoint = keyof CoreEndpoints;\n\n");
    out.push_str("export interface BulkEndpoints {\n");
    out.push_str(&format_interface_entries(bulk_entries));
    out.push_str("}\n\nexport type BulkEndpoint = keyof BulkEndpoints;\n\n");
    out.push_str("export interface ByteEndpoints {\n");
    out.push_str(&format_interface_entries(byte_entries));
    out.push_str("}\n\nexport type ByteEndpoint = keyof ByteEndpoints;\n\n");
    out.push_str("export interface BinaryBodyEndpoints {\n");
    out.push_str(&format_interface_entries(binary_body_entries));
    out.push_str("}\n\nexport type BinaryBodyEndpoint = keyof BinaryBodyEndpoints;\n");
    out.push_str("\nexport type { CodedError, ErrorCode };\n");

    std::fs::write(generated_dir.join("core-contract.ts"), out).unwrap();
    emit_error_codes(generated_dir);
}

#[macro_export]
macro_rules! sync_ep {
    ($name:literal, $args:ty, $res:ty, |$st:ident, $a:ident| $body:expr) => {
        $crate::ipc::contract::EndpointSpec {
            name: $name,
            heavy: false,
            response_kind: $crate::ipc::contract::ResponseKind::Json,
            handler: |$st, raw| {
                Box::pin(async move {
                    let $a: $args = $crate::ipc::contract::parse_args(raw)?;
                    let res: $crate::error::AppResult<$res> = $body;
                    let value = res.map_err(|e| $crate::ipc::contract::coded_error_of(&e))?;
                    Ok($crate::ipc::contract::HandlerOutput::json(value))
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$args>(dir, imports);
                $crate::ipc::contract::collect_type_exports::<$res>(dir, imports);
                (<$args as ts_rs::TS>::name(), <$res as ts_rs::TS>::name())
            },
        }
    };
    ($name:literal, $args:ty, $res:ty, $cmd:path) => {
        $crate::sync_ep!($name, $args, $res, |st, a| $cmd(st, a))
    };
}

#[macro_export]
macro_rules! heavy_ep {
    ($name:literal, $args:ty, $res:ty, |$st:ident, $a:ident| $body:expr) => {
        $crate::ipc::contract::EndpointSpec {
            name: $name,
            heavy: true,
            response_kind: $crate::ipc::contract::ResponseKind::Json,
            handler: |$st, raw| {
                Box::pin(async move {
                    let $a: $args = $crate::ipc::contract::parse_args(raw)?;
                    let res: $crate::error::AppResult<$res> = $body;
                    let value = res.map_err(|e| $crate::ipc::contract::coded_error_of(&e))?;
                    Ok($crate::ipc::contract::HandlerOutput::json(value))
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$args>(dir, imports);
                $crate::ipc::contract::collect_type_exports::<$res>(dir, imports);
                (<$args as ts_rs::TS>::name(), <$res as ts_rs::TS>::name())
            },
        }
    };
    ($name:literal, $args:ty, $res:ty, $cmd:path) => {
        $crate::heavy_ep!($name, $args, $res, |st, a| $cmd(st, a))
    };
}

#[macro_export]
macro_rules! sync_unit_ep {
    ($name:literal, $res:ty, |$st:ident| $body:expr) => {
        $crate::ipc::contract::EndpointSpec {
            name: $name,
            heavy: false,
            response_kind: $crate::ipc::contract::ResponseKind::Json,
            handler: |$st, raw| {
                Box::pin(async move {
                    let _args: $crate::commands::args::EmptyArgs =
                        $crate::ipc::contract::parse_args(raw)?;
                    let res: $crate::error::AppResult<$res> = $body;
                    let value = res.map_err(|e| $crate::ipc::contract::coded_error_of(&e))?;
                    Ok($crate::ipc::contract::HandlerOutput::json(value))
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$crate::commands::args::EmptyArgs>(
                    dir, imports,
                );
                $crate::ipc::contract::collect_type_exports::<$res>(dir, imports);
                (
                    <$crate::commands::args::EmptyArgs as ts_rs::TS>::name(),
                    <$res as ts_rs::TS>::name(),
                )
            },
        }
    };
    ($name:literal, $res:ty, $cmd:path) => {
        $crate::sync_unit_ep!($name, $res, |st| $cmd(st))
    };
}

#[macro_export]
macro_rules! heavy_unit_ep {
    ($name:literal, $res:ty, |$st:ident| $body:expr) => {
        $crate::ipc::contract::EndpointSpec {
            name: $name,
            heavy: true,
            response_kind: $crate::ipc::contract::ResponseKind::Json,
            handler: |$st, raw| {
                Box::pin(async move {
                    let _args: $crate::commands::args::EmptyArgs =
                        $crate::ipc::contract::parse_args(raw)?;
                    let res: $crate::error::AppResult<$res> = $body;
                    let value = res.map_err(|e| $crate::ipc::contract::coded_error_of(&e))?;
                    Ok($crate::ipc::contract::HandlerOutput::json(value))
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$crate::commands::args::EmptyArgs>(
                    dir, imports,
                );
                $crate::ipc::contract::collect_type_exports::<$res>(dir, imports);
                (
                    <$crate::commands::args::EmptyArgs as ts_rs::TS>::name(),
                    <$res as ts_rs::TS>::name(),
                )
            },
        }
    };
    ($name:literal, $res:ty, $cmd:path) => {
        $crate::heavy_unit_ep!($name, $res, |st| $cmd(st))
    };
}

#[macro_export]
macro_rules! async_ep {
    ($name:literal, $args:ty, $res:ty, |$st:ident, $a:ident| $body:expr) => {
        $crate::ipc::contract::EndpointSpec {
            name: $name,
            heavy: false,
            response_kind: $crate::ipc::contract::ResponseKind::Json,
            handler: |$st, raw| {
                Box::pin(async move {
                    let $a: $args = $crate::ipc::contract::parse_args(raw)?;
                    let res: $crate::error::AppResult<$res> = $body.await;
                    let value = res.map_err(|e| $crate::ipc::contract::coded_error_of(&e))?;
                    Ok($crate::ipc::contract::HandlerOutput::json(value))
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$args>(dir, imports);
                $crate::ipc::contract::collect_type_exports::<$res>(dir, imports);
                (<$args as ts_rs::TS>::name(), <$res as ts_rs::TS>::name())
            },
        }
    };
    ($name:literal, $args:ty, $res:ty, $cmd:path) => {
        $crate::async_ep!($name, $args, $res, |st, a| $cmd(st, a))
    };
}

#[macro_export]
macro_rules! heavy_text_ep {
    ($name:literal, $trace_name:literal, $args:ty, |$st:ident, $a:ident| $body:expr) => {
        $crate::ipc::contract::EndpointSpec {
            name: $name,
            heavy: true,
            response_kind: $crate::ipc::contract::ResponseKind::Json,
            handler: |$st, raw| {
                Box::pin(async move {
                    let $a: $args = $crate::ipc::contract::parse_args(raw)?;
                    let t0 = $crate::ipc::trace::is_enabled().then(std::time::Instant::now);
                    let text: String = $body?;
                    let t1 = t0.map(|_| std::time::Instant::now());
                    let payload_bytes = text.len();
                    if let (Some(start), Some(mid)) = (t0, t1) {
                        $crate::ipc::trace::push_text_span($trace_name, payload_bytes, start, mid);
                    }
                    Ok($crate::ipc::contract::HandlerOutput::json_text(text))
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$args>(dir, imports);
                $crate::ipc::contract::collect_type_exports::<String>(dir, imports);
                (<$args as ts_rs::TS>::name(), <String as ts_rs::TS>::name())
            },
        }
    };
    ($name:literal, $trace_name:literal, $args:ty, $cmd:path) => {
        $crate::heavy_text_ep!($name, $trace_name, $args, |st, a| $cmd(st, a))
    };
}

#[macro_export]
macro_rules! bulk_sync_ep {
    ($name:literal, $args:ty, $cmd:path) => {
        $crate::ipc::contract::BulkEndpointSpec {
            name: $name,
            heavy: true,
            handler: |st, raw| {
                Box::pin(async move {
                    let args: $args = $crate::ipc::contract::parse_args(raw)?;
                    let t0 = $crate::ipc::trace::is_enabled().then(std::time::Instant::now);
                    let bytes =
                        $cmd(st, args).map_err(|e| $crate::ipc::contract::coded_error_of(&e))?;
                    if let Some(start) = t0 {
                        let elapsed_us = start.elapsed().as_micros() as u64;
                        $crate::ipc::trace::push($crate::ipc::trace::RustIpcSpan {
                            cmd: $name,
                            payload_format: "binary",
                            payload_bytes: bytes.len(),
                            lock_wait_us: 0,
                            disk_io_us: 0,
                            parse_us: elapsed_us,
                            serialize_us: 0,
                            rust_total_us: elapsed_us,
                        });
                    }
                    Ok(bytes)
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$args>(dir, imports);
                <$args as ts_rs::TS>::name()
            },
        }
    };
    ($name:literal, $cmd:path) => {
        $crate::ipc::contract::BulkEndpointSpec {
            name: $name,
            heavy: true,
            handler: |st, raw| {
                Box::pin(async move {
                    let _args: $crate::commands::args::EmptyArgs =
                        $crate::ipc::contract::parse_args(raw)?;
                    let t0 = $crate::ipc::trace::is_enabled().then(std::time::Instant::now);
                    let bytes = $cmd(st).map_err(|e| $crate::ipc::contract::coded_error_of(&e))?;
                    if let Some(start) = t0 {
                        let elapsed_us = start.elapsed().as_micros() as u64;
                        $crate::ipc::trace::push($crate::ipc::trace::RustIpcSpan {
                            cmd: $name,
                            payload_format: "binary",
                            payload_bytes: bytes.len(),
                            lock_wait_us: 0,
                            disk_io_us: 0,
                            parse_us: elapsed_us,
                            serialize_us: 0,
                            rust_total_us: elapsed_us,
                        });
                    }
                    Ok(bytes)
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$crate::commands::args::EmptyArgs>(
                    dir, imports,
                );
                <$crate::commands::args::EmptyArgs as ts_rs::TS>::name()
            },
        }
    };
}

/// Byte-input endpoint: JSON args plus one raw blob in, coded value/error out.
#[macro_export]
macro_rules! bytes_ep {
    ($name:literal, $args:ty, $res:ty, |$st:ident, $a:ident, $b:ident| $body:expr) => {
        $crate::ipc::contract::ByteEndpointSpec {
            name: $name,
            heavy: true,
            handler: |$st, raw, $b: Vec<u8>| {
                Box::pin(async move {
                    let $a: $args = $crate::ipc::contract::parse_args(raw)?;
                    let res: $crate::error::AppResult<$res> = $body;
                    let value = res.map_err(|e| $crate::ipc::contract::coded_error_of(&e))?;
                    Ok($crate::ipc::contract::HandlerOutput::json(value))
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$args>(dir, imports);
                $crate::ipc::contract::collect_type_exports::<$res>(dir, imports);
                (<$args as ts_rs::TS>::name(), <$res as ts_rs::TS>::name())
            },
        }
    };
}

/// Byte-input async endpoint: JSON args plus one raw blob in, coded value/error out.
#[macro_export]
macro_rules! bytes_async_ep {
    ($name:literal, $args:ty, $res:ty, |$st:ident, $a:ident, $b:ident| $body:expr) => {
        $crate::ipc::contract::ByteEndpointSpec {
            name: $name,
            heavy: false,
            handler: |$st, raw, $b: Vec<u8>| {
                Box::pin(async move {
                    let $a: $args = $crate::ipc::contract::parse_args(raw)?;
                    let res: $crate::error::AppResult<$res> = $body.await;
                    let value = res.map_err(|e| $crate::ipc::contract::coded_error_of(&e))?;
                    Ok($crate::ipc::contract::HandlerOutput::json(value))
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$args>(dir, imports);
                $crate::ipc::contract::collect_type_exports::<$res>(dir, imports);
                (<$args as ts_rs::TS>::name(), <$res as ts_rs::TS>::name())
            },
        }
    };
}

/// Binary-body endpoint: JSON args in, metadata JSON + raw body bytes out.
#[macro_export]
macro_rules! binary_body_ep {
    ($name:literal, $args:ty, $meta:ty, |$st:ident, $a:ident| $body:expr) => {
        $crate::ipc::contract::BinaryBodyEndpointSpec {
            name: $name,
            heavy: true,
            handler: |$st, raw| {
                Box::pin(async move {
                    let $a: $args = $crate::ipc::contract::parse_args(raw)?;
                    let t0 = $crate::ipc::trace::is_enabled().then(std::time::Instant::now);
                    let res: $crate::error::AppResult<($meta, _)> = $body;
                    let t1 = t0.map(|_| std::time::Instant::now());
                    let (meta, bytes) =
                        res.map_err(|e| $crate::ipc::contract::coded_error_of(&e))?;
                    if let (Some(start), Some(mid)) = (t0, t1) {
                        let end = std::time::Instant::now();
                        $crate::ipc::trace::push($crate::ipc::trace::RustIpcSpan {
                            cmd: $name,
                            payload_format: "binary",
                            payload_bytes: bytes.len(),
                            lock_wait_us: 0,
                            disk_io_us: (mid - start).as_micros() as u64,
                            parse_us: 0,
                            serialize_us: (end - mid).as_micros() as u64,
                            rust_total_us: (end - start).as_micros() as u64,
                        });
                    }
                    Ok((
                        $crate::ipc::contract::JsonPayload::new(meta),
                        $crate::ipc::contract::BinaryBodyBytes::from(bytes),
                    ))
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$args>(dir, imports);
                $crate::ipc::contract::collect_type_exports::<$meta>(dir, imports);
                (<$args as ts_rs::TS>::name(), <$meta as ts_rs::TS>::name())
            },
        }
    };
}

#[macro_export]
macro_rules! bulk_async_ep {
    ($name:literal, $args:ty, $cmd:path) => {
        $crate::ipc::contract::BulkEndpointSpec {
            name: $name,
            heavy: false,
            handler: |st, raw| {
                Box::pin(async move {
                    let args: $args = $crate::ipc::contract::parse_args(raw)?;
                    let t0 = $crate::ipc::trace::is_enabled().then(std::time::Instant::now);
                    let bytes = $cmd(st, args)
                        .await
                        .map_err(|e| $crate::ipc::contract::coded_error_of(&e))?;
                    if let Some(start) = t0 {
                        let elapsed_us = start.elapsed().as_micros() as u64;
                        $crate::ipc::trace::push($crate::ipc::trace::RustIpcSpan {
                            cmd: $name,
                            payload_format: "binary",
                            payload_bytes: bytes.len(),
                            lock_wait_us: 0,
                            disk_io_us: 0,
                            parse_us: elapsed_us,
                            serialize_us: 0,
                            rust_total_us: elapsed_us,
                        });
                    }
                    Ok(bytes)
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$args>(dir, imports);
                <$args as ts_rs::TS>::name()
            },
        }
    };
    ($name:literal, $cmd:path) => {
        $crate::ipc::contract::BulkEndpointSpec {
            name: $name,
            heavy: false,
            handler: |st, raw| {
                Box::pin(async move {
                    let _args: $crate::commands::args::EmptyArgs =
                        $crate::ipc::contract::parse_args(raw)?;
                    let t0 = $crate::ipc::trace::is_enabled().then(std::time::Instant::now);
                    let bytes = $cmd(st)
                        .await
                        .map_err(|e| $crate::ipc::contract::coded_error_of(&e))?;
                    if let Some(start) = t0 {
                        let elapsed_us = start.elapsed().as_micros() as u64;
                        $crate::ipc::trace::push($crate::ipc::trace::RustIpcSpan {
                            cmd: $name,
                            payload_format: "binary",
                            payload_bytes: bytes.len(),
                            lock_wait_us: 0,
                            disk_io_us: 0,
                            parse_us: elapsed_us,
                            serialize_us: 0,
                            rust_total_us: elapsed_us,
                        });
                    }
                    Ok(bytes)
                })
            },
            export_types: |dir, imports| {
                $crate::ipc::contract::collect_type_exports::<$crate::commands::args::EmptyArgs>(
                    dir, imports,
                );
                <$crate::commands::args::EmptyArgs as ts_rs::TS>::name()
            },
        }
    };
}
