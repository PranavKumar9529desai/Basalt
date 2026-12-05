//! Gate tests against a local loopback mock server.
//!
//! The mock server speaks plain HTTP on `127.0.0.1`, so [`TestConfig`] provides
//! the only seam into the pipeline: pinned DNS answers and the loopback/plain
//! HTTP allowance. Production code (`MediaFetcher::new`) is never weakened —
//! the same [`validate_all`] and allowlist checks run in both modes.

use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use crate::fetch::{CancellationToken, MediaFetcher, TestConfig};
use crate::{FetchError, HostPolicy};

const HOST: &str = "cdn.claudeusercontent.com";

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89";
const SVG: &[u8] =
    br#"<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>"#;

// Mock HTTP server

struct MockServer {
    port: u16,
    requests: Arc<Mutex<Vec<String>>>,
}

impl MockServer {
    fn start() -> Self {
        let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind mock server");
        let port = listener.local_addr().unwrap().port();
        let requests: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let log = Arc::clone(&requests);

        thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let log = Arc::clone(&log);
                thread::spawn(move || handle_connection(&mut stream, &log));
            }
        });

        Self { port, requests }
    }

    fn url(&self, route: &str) -> String {
        format!("http://{HOST}:{}/{route}", self.port)
    }

    fn hits(&self) -> usize {
        self.requests.lock().unwrap().len()
    }

    fn request_log(&self) -> String {
        self.requests.lock().unwrap().join("\n")
    }
}

fn handle_connection(stream: &mut TcpStream, log: &Mutex<Vec<String>>) {
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .expect("read timeout");
    let mut buf = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        match stream.read(&mut chunk) {
            Ok(0) => return,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
            Err(_) => return,
        }
        if buf.windows(4).any(|w| w == b"\r\n\r\n") || buf.len() > 64 * 1024 {
            break;
        }
    }
    let request = String::from_utf8_lossy(&buf).into_owned();
    let path = request
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .unwrap_or("/")
        .to_owned();
    log.lock().unwrap().push(request);
    respond(stream, &path);
}

fn respond(stream: &mut TcpStream, path: &str) {
    match path {
        "/png" => send(stream, 200, &[("Content-Type", "image/png")], PNG),
        "/svg" => send(stream, 200, &[("Content-Type", "image/svg+xml")], SVG),
        "/html-as-png" => send(
            stream,
            200,
            &[("Content-Type", "image/png")],
            b"<!DOCTYPE html><html><body>not an image</body></html>",
        ),
        "/png-as-svg" => send(stream, 200, &[("Content-Type", "image/svg+xml")], PNG),
        "/no-type" => send(stream, 200, &[], PNG),
        "/brotli" => send(
            stream,
            200,
            &[("Content-Type", "image/png"), ("Content-Encoding", "br")],
            PNG,
        ),
        "/gzip-bomb" => send(
            stream,
            200,
            &[("Content-Type", "image/png"), ("Content-Encoding", "gzip")],
            &gzip_bomb(),
        ),
        "/redirect-private" => send_redirect(stream, "http://private.claudeusercontent.com/png"),
        "/redirect-evil" => send_redirect(stream, "http://evil.test/png"),
        "/redirect-loop" => send_redirect(stream, "/redirect-loop"),
        "/slow" => slow(stream),
        _ => send(stream, 404, &[("Content-Type", "text/plain")], b"not found"),
    }
}

fn send(stream: &mut TcpStream, status: u16, headers: &[(&str, &str)], body: &[u8]) {
    let mut head = format!(
        "HTTP/1.1 {status} Mock\r\nContent-Length: {}\r\nConnection: close\r\n",
        body.len()
    );
    for (name, value) in headers {
        head.push_str(name);
        head.push_str(": ");
        head.push_str(value);
        head.push_str("\r\n");
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn send_redirect(stream: &mut TcpStream, location: &str) {
    send(
        stream,
        302,
        &[("Location", location), ("Content-Type", "text/plain")],
        b"redirecting",
    );
}

fn slow(stream: &mut TcpStream) {
    let head = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        PNG.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(&PNG[..4]);
    let _ = stream.flush();
    thread::sleep(Duration::from_millis(700));
    let _ = stream.write_all(&PNG[4..]);
    let _ = stream.flush();
}

fn gzip_bomb() -> Vec<u8> {
    let mut payload = PNG.to_vec();
    payload.resize(11 * 1024 * 1024, 0);
    let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    encoder.write_all(&payload).unwrap();
    encoder.finish().unwrap()
}

// Fetcher helpers

/// A test seam: pinned DNS answers, plain HTTP and loopback allowed.
fn loopback_seam(dns: Vec<(&str, Vec<IpAddr>)>) -> TestConfig {
    TestConfig {
        allow_http: true,
        allow_loopback: true,
        dns: dns
            .into_iter()
            .map(|(host, ips)| (host.to_owned(), ips))
            .collect(),
        ..TestConfig::default()
    }
}

/// The standard seam: `HOST` resolves to the loopback mock server.
fn seam(server: &MockServer) -> TestConfig {
    let _ = server;
    loopback_seam(vec![(HOST, vec![IpAddr::V4(Ipv4Addr::LOCALHOST)])])
}

fn fetcher(server: &MockServer) -> MediaFetcher {
    MediaFetcher::for_tests(seam(server))
}

fn assert_err(server: &MockServer, route: &str, check: impl Fn(&FetchError) -> bool) {
    let result = fetcher(server).fetch(&server.url(route), &CancellationToken::new());
    match result {
        Err(err) => assert!(check(&err), "unexpected error for {route}: {err:?}"),
        Ok(image) => panic!(
            "{route} should have failed, got {} bytes of {}",
            image.bytes.len(),
            image.ext
        ),
    }
}

// Gate 1 — scheme

#[test]
fn non_https_schemes_are_rejected_before_any_socket() {
    let fetcher = MediaFetcher::for_tests(TestConfig {
        allow_http: false,
        ..TestConfig::default()
    });

    for url in [
        "http://claudeusercontent.com/a.png",
        "file:///etc/passwd",
        "data:image/png;base64,AAAA",
        "blob:https://claudeusercontent.com/1234",
        "javascript:alert(1)",
        "ftp://claudeusercontent.com/a.png",
    ] {
        let err = fetcher
            .fetch(url, &CancellationToken::new())
            .expect_err(url);
        assert!(
            matches!(err, FetchError::UnsupportedScheme(_)),
            "{url} → {err:?}"
        );
    }
}

// Gate 2 — allowlist

#[test]
fn host_outside_the_allowlist_never_reaches_the_server() {
    let server = MockServer::start();
    let mut config = seam(&server);
    config.dns.insert(
        "evil-claudeusercontent.com".to_owned(),
        vec![IpAddr::V4(Ipv4Addr::LOCALHOST)],
    );

    let url = format!("http://evil-claudeusercontent.com:{}/png", server.port);
    let err = MediaFetcher::for_tests(config)
        .fetch_with_policy(&url, &CancellationToken::new(), HostPolicy::AiChatsOnly)
        .expect_err("host must be rejected");
    assert!(matches!(err, FetchError::HostNotAllowed(_)), "{err:?}");
    assert_eq!(server.hits(), 0);
}

// Gate 3 — resolved addresses

#[test]
fn private_dns_answer_rejects_the_request() {
    let config = loopback_seam(vec![(HOST, vec![IpAddr::V4(Ipv4Addr::new(10, 1, 2, 3))])]);

    let url = format!("http://{HOST}/png");
    let err = MediaFetcher::for_tests(config)
        .fetch(&url, &CancellationToken::new())
        .expect_err("private answer must be rejected");
    assert!(
        matches!(err, FetchError::ForbiddenAddress(ip) if ip == IpAddr::V4(Ipv4Addr::new(10, 1, 2, 3))),
        "{err:?}"
    );
}

#[test]
fn one_forbidden_answer_rejects_the_whole_dns_response() {
    let config = loopback_seam(vec![(
        HOST,
        vec![
            IpAddr::V4(Ipv4Addr::LOCALHOST),
            IpAddr::V4(Ipv4Addr::new(10, 0, 0, 5)),
        ],
    )]);

    let url = format!("http://{HOST}/png");
    let err = MediaFetcher::for_tests(config)
        .fetch(&url, &CancellationToken::new())
        .expect_err("mixed answer must be rejected");
    assert!(
        matches!(err, FetchError::ForbiddenAddress(ip) if ip == IpAddr::V4(Ipv4Addr::new(10, 0, 0, 5))),
        "{err:?}"
    );
}

#[test]
fn ipv4_mapped_ipv6_private_answer_is_rejected() {
    let config = loopback_seam(vec![(HOST, vec!["::ffff:192.168.1.7".parse().unwrap()])]);

    let url = format!("http://{HOST}/png");
    let err = MediaFetcher::for_tests(config)
        .fetch(&url, &CancellationToken::new())
        .expect_err("mapped private answer must be rejected");
    assert!(matches!(err, FetchError::ForbiddenAddress(_)), "{err:?}");
}

// Gate 5 — redirects

#[test]
fn redirect_to_a_private_dns_host_is_rejected() {
    let server = MockServer::start();
    let config = loopback_seam(vec![
        (HOST, vec![IpAddr::V4(Ipv4Addr::LOCALHOST)]),
        (
            "private.claudeusercontent.com",
            vec![IpAddr::V4(Ipv4Addr::new(10, 9, 9, 9))],
        ),
    ]);

    let result = MediaFetcher::for_tests(config)
        .fetch(&server.url("redirect-private"), &CancellationToken::new());
    assert!(
        matches!(result, Err(FetchError::ForbiddenAddress(_))),
        "{result:?}"
    );
    assert_eq!(server.hits(), 1, "the redirect target must not be dialled");
}

#[test]
fn redirect_to_a_non_allowlisted_host_is_rejected() {
    let server = MockServer::start();
    let err = fetcher(&server)
        .fetch_with_policy(
            &server.url("redirect-evil"),
            &CancellationToken::new(),
            HostPolicy::AiChatsOnly,
        )
        .expect_err("redirect to evil.test must be rejected under AiChatsOnly");
    assert!(
        matches!(err, FetchError::HostNotAllowed(ref host) if host == "evil.test"),
        "{err:?}"
    );
    assert_eq!(server.hits(), 1);
}

#[test]
fn redirect_chain_stops_at_two_hops() {
    let server = MockServer::start();
    assert_err(&server, "redirect-loop", |err| {
        matches!(err, FetchError::TooManyRedirects)
    });
    // Initial request plus exactly two followed hops.
    assert_eq!(server.hits(), 3);
}

// Gate 7 — body cap

#[test]
fn oversized_decompressed_body_is_rejected() {
    let server = MockServer::start();
    assert_err(&server, "gzip-bomb", |err| {
        matches!(err, FetchError::BodyTooLarge)
    });
}

#[test]
fn unknown_content_encoding_is_rejected() {
    let server = MockServer::start();
    assert_err(
        &server,
        "brotli",
        |err| matches!(err, FetchError::UnsupportedContentEncoding(enc) if enc == "br"),
    );
}

// Gate 8 — content type

#[test]
fn html_masquerading_as_png_is_rejected() {
    let server = MockServer::start();
    assert_err(&server, "html-as-png", |err| {
        matches!(err, FetchError::ContentTypeMismatch { sniffed: None, .. })
    });
}

#[test]
fn png_masquerading_as_svg_is_rejected() {
    let server = MockServer::start();
    assert_err(&server, "png-as-svg", |err| {
        matches!(err, FetchError::SvgNotTextual)
    });
}

#[test]
fn missing_content_type_is_rejected() {
    let server = MockServer::start();
    assert_err(&server, "no-type", |err| {
        matches!(err, FetchError::MissingContentType)
    });
}

// Gate 9 — timeouts

#[test]
fn slow_body_times_out_on_the_wall_clock() {
    let server = MockServer::start();
    let mut config = seam(&server);
    config.wall_clock = Some(Duration::from_millis(250));

    let started = Instant::now();
    let result =
        MediaFetcher::for_tests(config).fetch(&server.url("slow"), &CancellationToken::new());
    assert!(matches!(result, Err(FetchError::Timeout)), "{result:?}");
    assert!(started.elapsed() < Duration::from_secs(2));
}

// Gate 10 — cancellation

#[test]
fn cancelled_before_the_call_returns_cancelled() {
    let server = MockServer::start();
    let token = CancellationToken::new();
    token.cancel();
    let result = fetcher(&server).fetch(&server.url("png"), &token);
    assert!(matches!(result, Err(FetchError::Cancelled)), "{result:?}");
    assert_eq!(server.hits(), 0);
}

#[test]
fn cancel_token_aborts_an_in_flight_fetch() {
    let server = MockServer::start();
    let mut config = seam(&server);
    config.wall_clock = Some(Duration::from_secs(5));
    let fetcher = MediaFetcher::for_tests(config);

    let token = CancellationToken::new();
    let trigger = token.clone();
    let canceller = thread::spawn(move || {
        thread::sleep(Duration::from_millis(150));
        trigger.cancel();
    });

    let result = fetcher.fetch(&server.url("slow"), &token);
    canceller.join().unwrap();
    assert!(matches!(result, Err(FetchError::Cancelled)), "{result:?}");
}

// Happy paths (gates 1-8 together) and gate 6 headers

#[test]
fn png_is_fetched_byte_for_byte() {
    let server = MockServer::start();
    let image = fetcher(&server)
        .fetch(&server.url("png"), &CancellationToken::new())
        .expect("png fetch");
    assert_eq!(image.bytes, PNG);
    assert_eq!(image.ext, "png");
    assert_eq!(image.content_type, "image/png");
    assert!(!image.script_untrusted);
}

#[test]
fn svg_is_fetched_and_tagged_script_untrusted() {
    let server = MockServer::start();
    let image = fetcher(&server)
        .fetch(&server.url("svg"), &CancellationToken::new())
        .expect("svg fetch");
    assert_eq!(image.bytes, SVG);
    assert_eq!(image.ext, "svg");
    assert_eq!(image.content_type, "image/svg+xml");
    assert!(image.script_untrusted);
}

#[test]
fn request_carries_no_credentials_cookies_or_referer() {
    let server = MockServer::start();
    fetcher(&server)
        .fetch(&server.url("png"), &CancellationToken::new())
        .expect("png fetch");

    let log = server.request_log().to_ascii_lowercase();
    assert!(log.contains("accept: image/*"), "{log}");
    assert!(log.contains("accept-encoding: gzip"), "{log}");
    for forbidden in [
        "cookie:",
        "referer:",
        "authorization:",
        "user:pass@",
        "proxy-",
    ] {
        assert!(
            !log.contains(forbidden),
            "request leaked `{forbidden}`:\n{log}"
        );
    }
}

#[test]
fn all_https_policy_allows_arbitrary_host_and_verifies_image() {
    let server = MockServer::start();
    let mut config = seam(&server);
    config.dns.insert(
        "cdn.example.com".to_owned(),
        vec![IpAddr::V4(Ipv4Addr::LOCALHOST)],
    );

    let url = format!("http://cdn.example.com:{}/png", server.port);
    let image = MediaFetcher::for_tests(config)
        .fetch_with_policy(&url, &CancellationToken::new(), HostPolicy::AllHttps)
        .expect("arbitrary host should succeed under AllHttps");
    assert_eq!(image.bytes, PNG);
    assert_eq!(image.ext, "png");
}

#[test]
fn all_https_policy_still_rejects_loopback_private_and_link_local_ips() {
    let ips = [
        IpAddr::V4(Ipv4Addr::LOCALHOST),
        IpAddr::V4(Ipv4Addr::new(10, 0, 0, 1)),
        IpAddr::V4(Ipv4Addr::new(169, 254, 169, 254)),
        "::1".parse().unwrap(),
        "::ffff:127.0.0.1".parse().unwrap(),
    ];
    for ip in ips {
        let mut config = loopback_seam(vec![("cdn.example.com", vec![ip])]);
        config.allow_loopback = false;
        let err = MediaFetcher::for_tests(config)
            .fetch_with_policy(
                "http://cdn.example.com/png",
                &CancellationToken::new(),
                HostPolicy::AllHttps,
            )
            .expect_err("non-public IP must be rejected under AllHttps");
        assert!(
            matches!(err, FetchError::ForbiddenAddress(got) if got == ip),
            "ip={ip} -> {err:?}"
        );
    }
}

#[test]
fn off_policy_rejects_before_any_socket() {
    let server = MockServer::start();
    let err = fetcher(&server)
        .fetch_with_policy(&server.url("png"), &CancellationToken::new(), HostPolicy::Off)
        .expect_err("Off policy must reject");
    assert!(matches!(err, FetchError::PolicyDisabled), "{err:?}");
    assert_eq!(server.hits(), 0);
}
