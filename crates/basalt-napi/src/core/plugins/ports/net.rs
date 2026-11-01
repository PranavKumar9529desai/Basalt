//! `NetPort` adapter.

use basalt_plugin_host::{HttpResponseData, NetPort};

/// Blocking HTTP client for the `net:http` capability. ureq with its default
/// rustls (ring) TLS; the plugin host runs port calls on a blocking task, so
/// blocking is the right threading model.
pub struct AppNetPort {
    agent: ureq::Agent,
}

impl Default for AppNetPort {
    fn default() -> Self {
        Self {
            agent: ureq::Agent::config_builder()
                .timeout_connect(Some(std::time::Duration::from_secs(10)))
                .timeout_global(Some(std::time::Duration::from_secs(30)))
                .build()
                .into(),
        }
    }
}

impl NetPort for AppNetPort {
    fn http_request(
        &self,
        url: &str,
        method: &str,
        body: Option<&str>,
    ) -> std::result::Result<HttpResponseData, String> {
        let request = ureq::http::Request::builder()
            .method(method)
            .uri(url)
            .body(body.unwrap_or("").to_string())
            .map_err(|e| format!("invalid request: {e}"))?;

        let mut response = self
            .agent
            .run(request)
            .map_err(|e| format!("network error: {e}"))?;

        let status = response.status().as_u16();
        let headers = response
            .headers()
            .iter()
            .map(|(name, value)| {
                (
                    name.to_string(),
                    value.to_str().unwrap_or_default().to_string(),
                )
            })
            .collect();
        let body = response
            .body_mut()
            .read_to_string()
            .map_err(|e| format!("failed to read response body: {e}"))?;

        Ok(HttpResponseData {
            status,
            headers,
            body,
        })
    }
}
