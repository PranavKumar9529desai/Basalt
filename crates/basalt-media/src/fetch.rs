//! The fetch pipeline: gates 5-10 around the validated transport.

use std::collections::HashMap;
use std::io::Read;
#[cfg(test)]
use std::net::IpAddr;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, LazyLock, Mutex};
use std::time::{Duration, Instant};

use flate2::read::MultiGzDecoder;
use ureq::http::header::{CONTENT_ENCODING, CONTENT_TYPE, LOCATION};
use ureq::http::{Response, StatusCode};

use crate::net::{self, PinTable, PinnedResolver};
use crate::sniff;
use crate::url::TargetUrl;
use crate::{FetchError, HostPolicy};

/// Gate 7: cap on *decompressed* body bytes.
const MAX_BODY_BYTES: usize = 10 * 1024 * 1024;
/// Gate 9: connect (and DNS) budget.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
/// Gate 9: whole-call budget, all redirect hops included.
const WALL_CLOCK: Duration = Duration::from_secs(15);
/// Gate 5: redirect hops after the initial request.
const MAX_REDIRECTS: usize = 2;
/// Gate 9: concurrent fetches allowed in this process. The caller still
/// enforces its own per-paste cap.
const MAX_CONCURRENT: usize = 4;

/// Gate 10: a per-call cancel flag shared with whoever owns the deadline.
///
/// [`Clone`] shares the flag, so one clone can be cancelled from another
/// thread (an ingest deadline) while [`fetch_image`] blocks.
#[derive(Clone, Debug, Default)]
pub struct CancellationToken {
    cancelled: Arc<AtomicBool>,
}

impl CancellationToken {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
    }

    #[must_use]
    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst)
    }

    pub(crate) fn check(&self) -> Result<(), FetchError> {
        if self.is_cancelled() {
            Err(FetchError::Cancelled)
        } else {
            Ok(())
        }
    }
}

/// Bytes that survived every gate.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FetchedImage {
    /// Decompressed body, at most 10 MiB.
    pub bytes: Vec<u8>,
    /// Canonical extension that agrees with the declared `Content-Type`.
    pub ext: &'static str,
    /// The declared media type (parameters stripped).
    pub content_type: String,
    /// `true` for SVG: active content that may only be rendered via `<img>`.
    pub script_untrusted: bool,
}

#[derive(Clone, Copy, Debug)]
struct Limits {
    max_body_bytes: usize,
    connect_timeout: Duration,
    wall_clock: Duration,
    max_redirects: usize,
    max_concurrent: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            max_body_bytes: MAX_BODY_BYTES,
            connect_timeout: CONNECT_TIMEOUT,
            wall_clock: WALL_CLOCK,
            max_redirects: MAX_REDIRECTS,
            max_concurrent: MAX_CONCURRENT,
        }
    }
}

/// Test-only seam: pinned DNS answers, a plain-http loopback mock server, and
/// shorter budgets. Production constructors never set this.
#[cfg(test)]
#[derive(Clone, Debug, Default)]
pub(crate) struct TestConfig {
    pub(crate) dns: HashMap<String, Vec<IpAddr>>,
    pub(crate) allow_http: bool,
    pub(crate) allow_loopback: bool,
    pub(crate) connect_timeout: Option<Duration>,
    pub(crate) wall_clock: Option<Duration>,
}

/// One guarded fetcher: a shared HTTP agent whose resolver only ever returns
/// addresses this crate validated.
pub(crate) struct MediaFetcher {
    agent: ureq::Agent,
    pins: PinTable,
    limits: Limits,
    allow_http: bool,
    slots: Arc<(Mutex<usize>, Condvar)>,
    #[cfg(test)]
    test: Option<TestConfig>,
}

impl MediaFetcher {
    pub(crate) fn new() -> Self {
        #[cfg(test)]
        {
            Self::build(Limits::default(), false, None)
        }
        #[cfg(not(test))]
        {
            Self::build(Limits::default(), false)
        }
    }

    #[cfg(test)]
    pub(crate) fn for_tests(test: TestConfig) -> Self {
        let mut limits = Limits::default();
        if let Some(timeout) = test.connect_timeout {
            limits.connect_timeout = timeout;
        }
        if let Some(wall_clock) = test.wall_clock {
            limits.wall_clock = wall_clock;
        }
        let allow_http = test.allow_http;
        Self::build(limits, allow_http, Some(test))
    }

    fn build(limits: Limits, allow_http: bool, #[cfg(test)] test: Option<TestConfig>) -> Self {
        let pins: PinTable = Arc::new(Mutex::new(HashMap::new()));
        let resolver = PinnedResolver::new(Arc::clone(&pins));

        let config = ureq::Agent::config_builder()
            // Gate 6: ignore `HTTPS_PROXY`/`ALL_PROXY` from the environment —
            // a proxy would take the name, not our pinned address.
            .proxy(None)
            .https_only(!allow_http)
            // Gate 5: redirected responses must come back to us, not be
            // followed inside the client.
            .max_redirects(0)
            .http_status_as_error(false)
            .accept("image/*")
            // Gate 7: ask for gzip; this crate decodes it under its own cap.
            .accept_encoding("gzip")
            .user_agent("basalt-media/0.1")
            .timeout_connect(Some(limits.connect_timeout))
            .timeout_resolve(Some(limits.connect_timeout))
            .timeout_global(Some(limits.wall_clock))
            .build();

        let agent = ureq::Agent::with_parts(
            config,
            ureq::unversioned::transport::DefaultConnector::default(),
            resolver,
        );

        Self {
            agent,
            pins,
            limits,
            allow_http,
            slots: Arc::new((Mutex::new(0), Condvar::new())),
            #[cfg(test)]
            test,
        }
    }

    fn allow_http(&self) -> bool {
        self.allow_http
    }

    #[cfg(test)]
    pub(crate) fn fetch(
        &self,
        raw_url: &str,
        cancel: &CancellationToken,
    ) -> Result<FetchedImage, FetchError> {
        self.fetch_with_policy(raw_url, cancel, HostPolicy::AllHttps)
    }

    pub(crate) fn fetch_with_policy(
        &self,
        raw_url: &str,
        cancel: &CancellationToken,
        policy: HostPolicy,
    ) -> Result<FetchedImage, FetchError> {
        if policy == HostPolicy::Off {
            return Err(FetchError::PolicyDisabled);
        }
        let deadline = Instant::now() + self.limits.wall_clock;
        let _permit = self.acquire(deadline, cancel)?;

        // Gates 1 and 2 for the initial URL, before any DNS or socket.
        let mut target = TargetUrl::parse_with_policy(raw_url, self.allow_http(), policy)?;
        let mut redirects = 0usize;

        loop {
            cancel.check()?;
            let budget = remaining(deadline)?;

            // Gate 3: resolve and validate every answer.
            let addrs = self.resolve(&target, budget.min(self.limits.connect_timeout), cancel)?;
            // Gate 4: pin them; the agent's resolver does no DNS of its own.
            self.pin(&target, addrs);

            let response = self.send(&target, remaining(deadline)?)?;
            let status = response.status();

            if status.is_redirection() {
                // Gate 5: manual, re-validated hops.
                if redirects == self.limits.max_redirects {
                    return Err(FetchError::TooManyRedirects);
                }
                let location =
                    header(&response, LOCATION).ok_or(FetchError::RedirectWithoutLocation)?;
                target = target.join_with_policy(&location, self.allow_http(), policy)?;
                redirects += 1;
                continue;
            }

            if status != StatusCode::OK {
                return Err(FetchError::HttpStatus(status.as_u16()));
            }
            return self.read_image(response, cancel, deadline);
        }
    }

    fn resolve(
        &self,
        target: &TargetUrl,
        timeout: Duration,
        cancel: &CancellationToken,
    ) -> Result<Vec<SocketAddr>, FetchError> {
        #[cfg(test)]
        if let Some(test) = &self.test {
            if let Some(ips) = test.dns.get(target.host()) {
                return net::validate_all(ips.clone(), target.port(), test.allow_loopback);
            }
        }
        net::resolve_dns(target.host(), target.port(), timeout, cancel)
    }

    fn pin(&self, target: &TargetUrl, addrs: Vec<SocketAddr>) {
        let key = net::pin_key(target.host(), target.port());
        if let Ok(mut pins) = self.pins.lock() {
            pins.insert(key, addrs);
        }
    }

    fn send(
        &self,
        target: &TargetUrl,
        budget: Duration,
    ) -> Result<Response<ureq::Body>, FetchError> {
        // Gate 6 lives in the agent config: no credentials, no cookies (the
        // `cookies` feature is off), no `Referer`, `Accept: image/*`.
        self.agent
            .get(target.as_str())
            .config()
            .timeout_global(Some(budget))
            .timeout_recv_body(Some(budget))
            .build()
            .call()
            .map_err(map_transport_error)
    }

    fn read_image(
        &self,
        response: Response<ureq::Body>,
        cancel: &CancellationToken,
        deadline: Instant,
    ) -> Result<FetchedImage, FetchError> {
        let content_type = header(&response, CONTENT_TYPE)
            .ok_or(FetchError::MissingContentType)?
            .trim()
            .to_owned();
        let encoding =
            header(&response, CONTENT_ENCODING).map(|value| value.trim().to_ascii_lowercase());

        let body = response.into_body();
        let raw = body
            .into_with_config()
            .limit(self.limits.max_body_bytes as u64)
            .reader();

        // Gate 7: ureq is built without its gzip feature so the bytes arriving
        // here are still compressed; decoding happens under our byte counter.
        let mut reader: Box<dyn Read> = match encoding.as_deref() {
            None | Some("") | Some("identity") => Box::new(raw),
            Some("gzip") | Some("x-gzip") => Box::new(MultiGzDecoder::new(raw)),
            Some(other) => return Err(FetchError::UnsupportedContentEncoding(other.to_owned())),
        };

        let bytes = read_capped(
            reader.as_mut(),
            self.limits.max_body_bytes,
            cancel,
            deadline,
        )?;
        // Gate 8.
        let ext = sniff::validate(&content_type, &bytes)?;
        let media_type = content_type
            .split(';')
            .next()
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase();

        Ok(FetchedImage {
            bytes,
            ext,
            content_type: media_type,
            script_untrusted: ext == "svg",
        })
    }

    /// Gate 9: at most [`MAX_CONCURRENT`] fetches in flight; waiters respect
    /// both the deadline and cancellation.
    fn acquire(
        &self,
        deadline: Instant,
        cancel: &CancellationToken,
    ) -> Result<SlotPermit, FetchError> {
        let mut active = self.slots.0.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            cancel.check()?;
            if *active < self.limits.max_concurrent {
                *active += 1;
                return Ok(SlotPermit {
                    slots: Arc::clone(&self.slots),
                });
            }
            let now = Instant::now();
            if now >= deadline {
                return Err(FetchError::Timeout);
            }
            let (guard, _) = self
                .slots
                .1
                .wait_timeout(active, deadline - now)
                .unwrap_or_else(|e| e.into_inner());
            active = guard;
        }
    }
}

/// Releases a concurrency slot when the fetch finishes or unwinds.
struct SlotPermit {
    slots: Arc<(Mutex<usize>, Condvar)>,
}

impl Drop for SlotPermit {
    fn drop(&mut self) {
        let mut active = self.slots.0.lock().unwrap_or_else(|e| e.into_inner());
        *active = active.saturating_sub(1);
        self.slots.1.notify_all();
    }
}

impl Default for MediaFetcher {
    fn default() -> Self {
        Self::new()
    }
}

fn header(response: &Response<ureq::Body>, name: ureq::http::header::HeaderName) -> Option<String> {
    response
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned)
}

fn remaining(deadline: Instant) -> Result<Duration, FetchError> {
    let now = Instant::now();
    if now >= deadline {
        Err(FetchError::Timeout)
    } else {
        Ok(deadline - now)
    }
}

/// Gate 7: count as bytes arrive; never trust `Content-Length`.
fn read_capped(
    reader: &mut dyn Read,
    max: usize,
    cancel: &CancellationToken,
    deadline: Instant,
) -> Result<Vec<u8>, FetchError> {
    let mut out = Vec::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        cancel.check()?;
        if Instant::now() >= deadline {
            return Err(FetchError::Timeout);
        }
        match reader.read(&mut buf) {
            Ok(0) => return Ok(out),
            Ok(n) => {
                out.extend_from_slice(&buf[..n]);
                if out.len() > max {
                    return Err(FetchError::BodyTooLarge);
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(classify_io(err, cancel, deadline)),
        }
    }
}

fn map_transport_error(err: ureq::Error) -> FetchError {
    match err {
        ureq::Error::Timeout(_) => FetchError::Timeout,
        ureq::Error::HostNotFound => FetchError::Resolve("host not found".to_owned()),
        ureq::Error::RequireHttpsOnly(_) => FetchError::UnsupportedScheme("http".to_owned()),
        other => FetchError::Transport(other.to_string()),
    }
}

fn classify_io(err: std::io::Error, cancel: &CancellationToken, deadline: Instant) -> FetchError {
    if cancel.is_cancelled() {
        return FetchError::Cancelled;
    }
    if err.kind() == std::io::ErrorKind::TimedOut || Instant::now() >= deadline {
        return FetchError::Timeout;
    }
    if let Some(inner) = err.get_ref().and_then(|e| e.downcast_ref::<ureq::Error>()) {
        match inner {
            ureq::Error::BodyExceedsLimit(_) => return FetchError::BodyTooLarge,
            ureq::Error::Timeout(_) => return FetchError::Timeout,
            _ => {}
        }
    }
    FetchError::Transport(err.to_string())
}

/// Process-wide fetcher: one HTTP agent, one pinned-address table, one gate-9
/// concurrency limiter.
static FETCHER: LazyLock<MediaFetcher> = LazyLock::new(MediaFetcher::new);

/// Fetch one remote image through every gate under [`HostPolicy::AllHttps`].
///
/// Blocking: callers MUST run this off the napi async thread pool.
pub fn fetch_image(url: &str, cancel: &CancellationToken) -> Result<FetchedImage, FetchError> {
    fetch_image_with_policy(url, cancel, HostPolicy::AllHttps)
}

/// Fetch one remote image through every gate under the given [`HostPolicy`].
///
/// Blocking: callers MUST run this off the napi async thread pool.
pub fn fetch_image_with_policy(
    url: &str,
    cancel: &CancellationToken,
    policy: HostPolicy,
) -> Result<FetchedImage, FetchError> {
    FETCHER.fetch_with_policy(url, cancel, policy)
}
