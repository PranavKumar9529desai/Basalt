//! Gates 1 and 2: scheme and host allowlist, applied to the original URL and
//! to every redirect target.
//!
//! `url::Url` does the RFC 3986 parsing and relative-reference joining; the
//! allowlist rules below are the only policy.

use url::Url;

use crate::FetchError;

/// Controls which remote `https://` hosts [`crate::fetch_image_with_policy`]
/// may connect to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum HostPolicy {
    /// Allow any `https://` host, subject to all other security gates
    /// (scheme, credentials, SSRF/private-IP blocking, DNS pinning,
    /// redirect re-validation, size cap, and magic-byte sniffing).
    #[default]
    AllHttps,
    /// Allow only the hardcoded AI-chat CDN suffix allowlist.
    AiChatsOnly,
    /// Disable all remote media fetching before any socket or DNS work.
    Off,
}

/// Hardcoded suffix allowlist. A host matches only when it *is* the domain or
/// ends with `.<domain>`, so `evil-claudeusercontent.com` and
/// `claudeusercontent.com.evil.test` both fail.
///
/// `images.openai.com` is OpenAI's inline-image CDN (the host ChatGPT puts in
/// `<img src>` and in copied `text/plain` links); it is listed as a host, not
/// as `openai.com`, so nothing else on that domain becomes fetchable.
const ALLOWED_HOST_SUFFIXES: [&str; 5] = [
    "claudeusercontent.com",
    "images.openai.com",
    "oaiusercontent.com",
    "googleusercontent.com",
    "ggpht.com",
];

/// A URL that already passed gates 1 and 2.
#[derive(Debug)]
pub(crate) struct TargetUrl {
    url: Url,
}

impl TargetUrl {
    pub(crate) fn parse_with_policy(
        raw: &str,
        allow_http: bool,
        policy: HostPolicy,
    ) -> Result<Self, FetchError> {
        if policy == HostPolicy::Off {
            return Err(FetchError::PolicyDisabled);
        }
        let url = Url::parse(raw).map_err(|_| FetchError::InvalidUrl)?;
        Self::from_url(url, allow_http, policy)
    }

    /// Resolve a `Location` header against this URL, then re-run gates 1 and 2.
    pub(crate) fn join_with_policy(
        &self,
        location: &str,
        allow_http: bool,
        policy: HostPolicy,
    ) -> Result<Self, FetchError> {
        if policy == HostPolicy::Off {
            return Err(FetchError::PolicyDisabled);
        }
        let joined = self
            .url
            .join(location)
            .map_err(|_| FetchError::InvalidRedirect)?;
        Self::from_url(joined, allow_http, policy)
    }

    fn from_url(url: Url, allow_http: bool, policy: HostPolicy) -> Result<Self, FetchError> {
        if policy == HostPolicy::Off {
            return Err(FetchError::PolicyDisabled);
        }
        let scheme = url.scheme();
        let scheme_allowed = scheme == "https" || (allow_http && scheme == "http");
        if !scheme_allowed {
            return Err(FetchError::UnsupportedScheme(scheme.to_owned()));
        }
        if !url.username().is_empty() || url.password().is_some() {
            return Err(FetchError::Credentials);
        }
        let host = url.host_str().ok_or(FetchError::InvalidUrl)?;
        if policy == HostPolicy::AiChatsOnly && !host_is_allowed(host) {
            return Err(FetchError::HostNotAllowed(host.to_owned()));
        }
        Ok(Self { url })
    }

    pub(crate) fn as_str(&self) -> &str {
        self.url.as_str()
    }

    /// Validated host — always ASCII, lowercased by `url`.
    pub(crate) fn host(&self) -> &str {
        self.url.host_str().unwrap_or_default()
    }

    pub(crate) fn port(&self) -> u16 {
        self.url.port_or_known_default().unwrap_or(443)
    }
}

fn host_is_allowed(host: &str) -> bool {
    ALLOWED_HOST_SUFFIXES.iter().any(|suffix| {
        host == *suffix
            || host
                .strip_suffix(suffix)
                .is_some_and(|prefix| prefix.ends_with('.'))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_ai_only(raw: &str) -> Result<TargetUrl, FetchError> {
        TargetUrl::parse_with_policy(raw, false, HostPolicy::AiChatsOnly)
    }

    #[test]
    fn allowlisted_hosts_pass() {
        for host in [
            "claudeusercontent.com",
            "a.claudeusercontent.com",
            "images.openai.com",
            "cdn.oaiusercontent.com",
            "lh3.googleusercontent.com",
            "images.ggpht.com",
        ] {
            let url = format!("https://{host}/img.png");
            assert!(
                parse_ai_only(&url).is_ok(),
                "{host} should be allowed"
            );
        }
    }

    #[test]
    fn allowlist_needs_a_dot_boundary() {
        for host in [
            "evil-claudeusercontent.com",
            "claudeusercontent.com.evil.test",
            "notclaudeusercontent.com",
            "ggpht.com.evil.test",
            "evilggpht.com",
            "images.openai.com.evil.test",
            "evilimages.openai.com",
        ] {
            let url = format!("https://{host}/img.png");
            assert!(
                matches!(
                    parse_ai_only(&url),
                    Err(FetchError::HostNotAllowed(_))
                ),
                "{host} should be rejected"
            );
        }
    }

    #[test]
    fn non_https_schemes_are_rejected_before_dns() {
        for raw in [
            "http://claudeusercontent.com/img.png",
            "file:///etc/passwd",
            "data:image/png;base64,AAAA",
            "blob:https://claudeusercontent.com/1234",
            "javascript:alert(1)",
            "ftp://claudeusercontent.com/img.png",
        ] {
            assert!(
                matches!(
                    parse_ai_only(raw),
                    Err(FetchError::UnsupportedScheme(_))
                ),
                "{raw} should be rejected"
            );
        }
    }

    #[test]
    fn credentials_are_rejected() {
        assert!(matches!(
            parse_ai_only("https://user:pass@claudeusercontent.com/img.png"),
            Err(FetchError::Credentials)
        ));
        assert!(matches!(
            parse_ai_only("https://user@claudeusercontent.com/img.png"),
            Err(FetchError::Credentials)
        ));
    }

    #[test]
    fn redirects_resolve_relative_locations_against_the_current_hop() {
        let base = parse_ai_only("https://a.claudeusercontent.com/a/b/img.png").unwrap();
        assert_eq!(
            base.join_with_policy("/c.png", false, HostPolicy::AiChatsOnly)
                .unwrap()
                .as_str(),
            "https://a.claudeusercontent.com/c.png"
        );
        assert_eq!(
            base.join_with_policy("sibling.png", false, HostPolicy::AiChatsOnly)
                .unwrap()
                .as_str(),
            "https://a.claudeusercontent.com/a/b/sibling.png"
        );
        assert_eq!(
            base.join_with_policy("//b.claudeusercontent.com/x.png", false, HostPolicy::AiChatsOnly)
                .unwrap()
                .as_str(),
            "https://b.claudeusercontent.com/x.png"
        );
    }

    #[test]
    fn redirects_re_run_the_host_gate() {
        let base = parse_ai_only("https://a.claudeusercontent.com/a.png").unwrap();
        assert!(matches!(
            base.join_with_policy("https://evil.test/a.png", false, HostPolicy::AiChatsOnly),
            Err(FetchError::HostNotAllowed(_))
        ));
        // A relative hop cannot leave the allowlisted host.
        assert_eq!(
            base.join_with_policy("../evil.test", false, HostPolicy::AiChatsOnly)
                .unwrap()
                .host(),
            "a.claudeusercontent.com"
        );
    }

    #[test]
    fn all_https_allows_arbitrary_hosts_but_still_enforces_scheme_and_credentials() {
        let ok = TargetUrl::parse_with_policy(
            "https://cdn.example.com/photo.png",
            false,
            HostPolicy::AllHttps,
        );
        assert!(ok.is_ok());

        assert!(matches!(
            TargetUrl::parse_with_policy("http://cdn.example.com/photo.png", false, HostPolicy::AllHttps),
            Err(FetchError::UnsupportedScheme(_))
        ));
        assert!(matches!(
            TargetUrl::parse_with_policy("https://user:pass@cdn.example.com/photo.png", false, HostPolicy::AllHttps),
            Err(FetchError::Credentials)
        ));
    }

    #[test]
    fn off_policy_rejects_even_allowlisted_hosts() {
        assert!(matches!(
            TargetUrl::parse_with_policy(
                "https://claudeusercontent.com/img.png",
                false,
                HostPolicy::Off,
            ),
            Err(FetchError::PolicyDisabled)
        ));
    }

    #[test]
    fn port_defaults_by_scheme() {
        let url = parse_ai_only("https://claudeusercontent.com/a.png").unwrap();
        assert_eq!(url.port(), 443);
        let url = parse_ai_only("https://claudeusercontent.com:8443/a.png").unwrap();
        assert_eq!(url.port(), 8443);
    }
}
