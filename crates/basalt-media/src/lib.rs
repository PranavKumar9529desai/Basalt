//! Guardrailed remote media fetch — the only place in Basalt that may open a
//! socket to a remote URL.
//!
//! The crate fetches bytes and returns them. It never writes files and never
//! decides where an asset lives; the caller (paste ingest) persists through the
//! vault's `save_attachment_impl`.
//!
//! Every request passes the same ten gates, in order, before a single byte is
//! read:
//!
//! 1. The scheme must be `https`; `http`, `file`, `data`, `blob`, `javascript`
//!    and everything else are rejected while parsing, before DNS.
//! 2. The host must match a hardcoded suffix allowlist on a dot boundary, so
//!    `evil-claudeusercontent.com` does not match `claudeusercontent.com`.
//! 3. DNS is resolved once by this crate and **every** resolved address must be
//!    public; loopback, private, link-local, ULA, unspecified and multicast
//!    answers reject the whole request. IPv4-mapped IPv6 (`::ffff:127.0.0.1`)
//!    is canonicalised first.
//! 4. The validated addresses are pinned into the HTTP client's resolver, which
//!    never resolves a name again — the socket goes to an address this crate
//!    checked (DNS-rebinding defence).
//! 5. Redirects are followed manually, at most two hops, each hop re-running
//!    gates 1-4.
//! 6. Requests carry no credentials, no cookies and no `Referer`; the only
//!    content negotiation is `Accept: image/*`.
//! 7. The body is stream-decompressed with a running byte counter that stops at
//!    10 MiB of *decompressed* data. `Content-Length` is never trusted.
//! 8. `Content-Type` must be one of the enumerated image types and must agree
//!    with the magic bytes; SVG is text, so it gets its own strict textual
//!    check and is tagged script-untrusted.
//! 9. 5 s connect budget (including DNS), 15 s wall clock per call, at most 4
//!    concurrent fetches per process.
//! 10. A [`CancellationToken`] lets a paste deadline abort in-flight work.
//!
//! ## Blocking
//!
//! [`fetch_image`] is synchronous and blocks on the network. Callers MUST run it
//! off the napi async thread pool — a dedicated blocking pool or
//! `spawn_blocking` — never inline on a thread that serves other IPC.
//!
//! ## SVG invariant
//!
//! [`FetchedImage::script_untrusted`] is `true` for SVG. Stored SVG stays
//! `AssetKind::Image` and is only ever rendered through `<img>`; it must never
//! be served to an iframe surface.

mod fetch;
mod net;
mod sniff;
mod url;

#[cfg(test)]
mod tests;

use std::net::IpAddr;

pub use fetch::{fetch_image, fetch_image_with_policy, CancellationToken, FetchedImage};
pub use url::HostPolicy;

/// Every way a guarded fetch can fail. None of these are retried internally:
/// the caller decides whether a paste fails as a whole.
#[derive(Debug, thiserror::Error)]
pub enum FetchError {
    /// The URL does not parse into an absolute URL.
    #[error("invalid url")]
    InvalidUrl,
    /// Gate 1: anything other than `https` (or the test-only `http` seam).
    #[error("scheme `{0}` is not allowed; remote media is https only")]
    UnsupportedScheme(String),
    /// Gate 2: host outside the hardcoded suffix allowlist.
    #[error("host `{0}` is not in the media allowlist")]
    HostNotAllowed(String),
    /// Gate 2: remote media fetching is disabled by policy.
    #[error("remote media fetch is disabled by policy")]
    PolicyDisabled,
    /// Gate 6: userinfo in the URL (`https://user:pass@host/`).
    #[error("url must not carry credentials")]
    Credentials,
    /// A redirect `Location` that does not resolve to an absolute URL.
    #[error("invalid redirect location")]
    InvalidRedirect,
    /// A 3xx response without a `Location` header.
    #[error("redirect response without a Location header")]
    RedirectWithoutLocation,
    /// Gate 5: more than two redirect hops.
    #[error("too many redirects")]
    TooManyRedirects,
    /// Gate 3/9: the name did not resolve, or resolution failed.
    #[error("dns resolution failed: {0}")]
    Resolve(String),
    /// Gate 3: DNS produced no addresses.
    #[error("dns returned no addresses")]
    NoAddresses,
    /// Gate 3: one resolved address is loopback/private/link-local/ULA/
    /// unspecified/multicast, so the entire request is refused.
    #[error("resolved address {0} is not a public unicast address")]
    ForbiddenAddress(IpAddr),
    /// A non-200, non-redirect status.
    #[error("http status {0}")]
    HttpStatus(u16),
    /// Gate 7: a content-encoding this crate will not decode.
    #[error("unsupported content-encoding `{0}`")]
    UnsupportedContentEncoding(String),
    /// Gate 7: decompressed body exceeded 10 MiB.
    #[error("response body exceeds the 10 MiB decompressed cap")]
    BodyTooLarge,
    /// Gate 8: no `Content-Type` header at all.
    #[error("response has no Content-Type")]
    MissingContentType,
    /// Gate 8: `Content-Type` is not one of the enumerated image types.
    #[error("content-type `{0}` is not an allowed image type")]
    UnsupportedContentType(String),
    /// Gate 8: `Content-Type` disagrees with the magic bytes. `sniffed` is the
    /// extension the bytes actually look like (`None` when nothing matched).
    #[error("content-type `{content_type}` does not match the sniffed bytes ({sniffed:?})")]
    ContentTypeMismatch {
        /// The declared media type.
        content_type: String,
        /// What [`basalt_types::infer_ext_from_data`] (plus the BMP signature)
        /// says the body is.
        sniffed: Option<&'static str>,
    },
    /// Gate 8: `Content-Type: image/svg+xml` whose body is not a textual SVG.
    #[error("image/svg+xml body is not a textual SVG document")]
    SvgNotTextual,
    /// Gate 10: the caller's cancellation token was tripped.
    #[error("fetch cancelled")]
    Cancelled,
    /// Gate 9: a budget expired (5 s connect/DNS, 15 s wall clock).
    #[error("fetch timed out")]
    Timeout,
    /// Any other transport/TLS failure.
    #[error("transport error: {0}")]
    Transport(String),
}
