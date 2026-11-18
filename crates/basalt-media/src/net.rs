//! Gates 3 and 4: our own DNS resolution, public-address validation, and the
//! pinning resolver that makes the HTTP client connect to exactly the addresses
//! this module validated.

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, ToSocketAddrs};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use ureq::http::Uri;
use ureq::unversioned::resolver::{ResolvedSocketAddrs, Resolver};
use ureq::unversioned::transport::NextTimeout;

use crate::fetch::CancellationToken;
use crate::FetchError;

/// `host:port` → addresses that passed [`validate_all`] for this fetch.
pub(crate) type PinTable = Arc<Mutex<HashMap<String, Vec<SocketAddr>>>>;

/// The client's only resolver: it never calls `getaddrinfo`.
///
/// A request reaches this resolver with the URL that is about to be dialled.
/// If this crate did not pin that `host:port` first, the request fails instead
/// of falling back to a second, unvalidated lookup.
#[derive(Debug)]
pub(crate) struct PinnedResolver {
    pins: PinTable,
}

impl PinnedResolver {
    pub(crate) fn new(pins: PinTable) -> Self {
        Self { pins }
    }
}

impl Resolver for PinnedResolver {
    fn resolve(
        &self,
        uri: &Uri,
        _config: &ureq::config::Config,
        _timeout: NextTimeout,
    ) -> Result<ResolvedSocketAddrs, ureq::Error> {
        let key = pin_key_from_uri(uri).ok_or(ureq::Error::HostNotFound)?;
        let pins = self.pins.lock().map_err(|_| ureq::Error::HostNotFound)?;
        let addrs = pins.get(&key).ok_or(ureq::Error::HostNotFound)?;
        let first = addrs.first().ok_or(ureq::Error::HostNotFound)?;

        let mut out = ResolvedSocketAddrs::from_fn(|_| *first);
        for addr in addrs {
            // `ResolvedSocketAddrs` holds at most 16; extra answers are
            // redundant duplicates of validated addresses.
            if out.try_push(*addr).is_err() {
                break;
            }
        }
        Ok(out)
    }
}

pub(crate) fn pin_key(host: &str, port: u16) -> String {
    format!("{}:{port}", host.to_ascii_lowercase())
}

fn pin_key_from_uri(uri: &Uri) -> Option<String> {
    let host = uri
        .host()?
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_ascii_lowercase();
    let port = uri.port_u16().or_else(|| match uri.scheme_str()? {
        "https" => Some(443),
        "http" => Some(80),
        _ => None,
    })?;
    Some(pin_key(&host, port))
}

/// Resolve `host` once, in a worker thread so the 5 s budget covers a hung
/// resolver, then validate every answer.
pub(crate) fn resolve_dns(
    host: &str,
    port: u16,
    timeout: Duration,
    cancel: &CancellationToken,
) -> Result<Vec<SocketAddr>, FetchError> {
    cancel.check()?;
    let target = format!("{host}:{port}");
    let (tx, rx) = mpsc::channel();
    thread::Builder::new()
        .name("basalt-media-dns".to_owned())
        .spawn(move || {
            let result = target
                .to_socket_addrs()
                .map(|iter| iter.map(|addr| addr.ip()).collect::<Vec<IpAddr>>());
            let _ = tx.send(result);
        })
        .map_err(|err| FetchError::Resolve(err.to_string()))?;

    let ips = match rx.recv_timeout(timeout) {
        Ok(Ok(ips)) => ips,
        Ok(Err(err)) => return Err(FetchError::Resolve(err.to_string())),
        Err(mpsc::RecvTimeoutError::Timeout) => return Err(FetchError::Timeout),
        Err(mpsc::RecvTimeoutError::Disconnected) => {
            return Err(FetchError::Resolve("resolver thread died".to_owned()))
        }
    };
    validate_all(ips, port, false)
}

/// Gate 3: refuse the request if **any** answer is non-public.
///
/// `allow_loopback` exists only for the `#[cfg(test)]` seam, which maps fixture
/// hostnames to a loopback mock server; production always passes `false`.
pub(crate) fn validate_all(
    ips: Vec<IpAddr>,
    port: u16,
    allow_loopback: bool,
) -> Result<Vec<SocketAddr>, FetchError> {
    if ips.is_empty() {
        return Err(FetchError::NoAddresses);
    }
    let mut addrs = Vec::with_capacity(ips.len());
    for ip in ips {
        if is_forbidden(ip) && !(allow_loopback && is_loopback(ip)) {
            return Err(FetchError::ForbiddenAddress(ip));
        }
        addrs.push(SocketAddr::new(ip, port));
    }
    Ok(addrs)
}

/// Canonicalise IPv4-embedded IPv6 before judging the address, so
/// `::ffff:127.0.0.1` (mapped) and `::127.0.0.1` (compatible) are both loopback
/// and never sneak past the v6 range checks.
fn canonical_v4(ip: IpAddr) -> Option<Ipv4Addr> {
    match ip {
        IpAddr::V4(v4) => Some(v4),
        IpAddr::V6(v6) => v6.to_ipv4(),
    }
}

pub(crate) fn is_loopback(ip: IpAddr) -> bool {
    match canonical_v4(ip) {
        Some(v4) => v4.is_loopback(),
        None => match ip {
            IpAddr::V6(v6) => v6.is_loopback(),
            IpAddr::V4(_) => false,
        },
    }
}

pub(crate) fn is_forbidden(ip: IpAddr) -> bool {
    match canonical_v4(ip) {
        Some(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_multicast()
                || v4.is_broadcast()
                || v4.octets()[0] == 0
        }
        None => match ip {
            IpAddr::V6(v6) => {
                v6.is_loopback()
                    || v6.is_unspecified()
                    || v6.is_multicast()
                    || v6.is_unique_local()
                    || v6.is_unicast_link_local()
            }
            IpAddr::V4(_) => false,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ip(raw: &str) -> IpAddr {
        raw.parse().unwrap()
    }

    #[test]
    fn rejects_every_non_public_range() {
        for raw in [
            "127.0.0.1",
            "127.1.2.3",
            "10.0.0.1",
            "172.16.0.1",
            "172.31.255.255",
            "192.168.1.1",
            "169.254.169.254",
            "0.0.0.0",
            "0.1.2.3",
            "224.0.0.1",
            "255.255.255.255",
            "::1",
            "::",
            "fe80::1",
            "fc00::1",
            "fd12:3456::1",
            "ff02::1",
        ] {
            assert!(is_forbidden(ip(raw)), "{raw} must be forbidden");
        }
    }

    #[test]
    fn rejects_ipv4_mapped_ipv6_after_canonicalisation() {
        for raw in [
            "::ffff:127.0.0.1",
            "::ffff:10.0.0.1",
            "::ffff:192.168.0.1",
            "::ffff:169.254.1.1",
            "::ffff:0.0.0.0",
            "::127.0.0.1",
            "::10.0.0.1",
        ] {
            assert!(is_forbidden(ip(raw)), "{raw} must be forbidden");
        }
    }

    #[test]
    fn allows_public_unicast() {
        for raw in [
            "1.1.1.1",
            "142.250.72.14",
            "2606:4700:4700::1111",
            "::ffff:1.1.1.1",
        ] {
            assert!(!is_forbidden(ip(raw)), "{raw} must be allowed");
        }
    }

    #[test]
    fn one_forbidden_answer_rejects_the_whole_request() {
        let mixed = vec![ip("1.1.1.1"), ip("10.0.0.5")];
        assert!(matches!(
            validate_all(mixed, 443, false),
            Err(FetchError::ForbiddenAddress(addr)) if addr == ip("10.0.0.5")
        ));

        let all_public = vec![ip("1.1.1.1"), ip("1.0.0.1")];
        assert_eq!(validate_all(all_public, 443, false).unwrap().len(), 2);
    }

    #[test]
    fn empty_dns_answer_is_an_error() {
        assert!(matches!(
            validate_all(Vec::new(), 443, false),
            Err(FetchError::NoAddresses)
        ));
    }

    #[test]
    fn pin_keys_ignore_case_and_default_the_port() {
        assert_eq!(
            pin_key("CDN.ClaudeUserContent.com", 443),
            "cdn.claudeusercontent.com:443"
        );
        let uri: Uri = "https://cdn.claudeusercontent.com/a.png".parse().unwrap();
        assert_eq!(
            pin_key_from_uri(&uri).as_deref(),
            Some("cdn.claudeusercontent.com:443")
        );
        let uri: Uri = "http://127.0.0.1:8123/a.png".parse().unwrap();
        assert_eq!(pin_key_from_uri(&uri).as_deref(), Some("127.0.0.1:8123"));
    }

    #[test]
    fn resolver_refuses_unpinned_hosts() {
        let pins: PinTable = Arc::new(Mutex::new(HashMap::new()));
        let resolver = PinnedResolver::new(pins.clone());
        let uri: Uri = "https://cdn.claudeusercontent.com/a.png".parse().unwrap();
        let err = resolver
            .resolve(
                &uri,
                &ureq::config::Config::default(),
                NextTimeout::default(),
            )
            .unwrap_err();
        assert!(matches!(err, ureq::Error::HostNotFound));
    }

    #[test]
    fn resolver_returns_the_pinned_addresses() {
        let pins: PinTable = Arc::new(Mutex::new(HashMap::new()));
        pins.lock().unwrap().insert(
            "cdn.claudeusercontent.com:443".to_owned(),
            vec![
                "1.1.1.1:443".parse().unwrap(),
                "[2606:4700:4700::1111]:443".parse().unwrap(),
            ],
        );
        let resolver = PinnedResolver::new(pins);
        let uri: Uri = "https://cdn.claudeusercontent.com/a.png".parse().unwrap();
        let addrs = resolver
            .resolve(
                &uri,
                &ureq::config::Config::default(),
                NextTimeout::default(),
            )
            .unwrap();
        assert_eq!(addrs.len(), 2);
        assert_eq!(addrs[0].to_string(), "1.1.1.1:443");
    }
}
