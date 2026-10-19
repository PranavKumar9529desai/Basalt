//! Shared generation tracking and capability primitives (ADR-065).
//!
//! Separates the generation counter authority (`GenerationSource`) from
//! consumer capability tokens (`GenerationToken`) and unservable cache
//! containers (`GenerationKeyed`).

use std::hash::{Hash, Hasher};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

/// Error returned when an operation or cache lookup encounters a stale generation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("generation is stale")]
pub struct StaleGenerationError;

/// The Authority: owns the atomic counter, mints tokens and bumps revisions.
#[derive(Clone, Debug)]
pub struct GenerationSource {
    current: Arc<AtomicU64>,
}

impl GenerationSource {
    pub fn new(initial: u64) -> Self {
        Self {
            current: Arc::new(AtomicU64::new(initial)),
        }
    }

    pub fn token(&self) -> GenerationToken {
        GenerationToken {
            id: self.current.load(Ordering::SeqCst),
            source: Arc::clone(&self.current),
        }
    }

    pub fn bump(&self) -> GenerationToken {
        let next = self.current.fetch_add(1, Ordering::SeqCst) + 1;
        GenerationToken {
            id: next,
            source: Arc::clone(&self.current),
        }
    }

    pub fn raw(&self) -> u64 {
        self.current.load(Ordering::SeqCst)
    }
}

impl Default for GenerationSource {
    fn default() -> Self {
        Self::new(0)
    }
}

/// The Worker Capability: unforgeable handle passed to background jobs.
///
/// Holds its own reference to the authority counter, allowing zero-argument
/// staleness checks in hot worker loops.
#[derive(Clone, Debug)]
pub struct GenerationToken {
    id: u64,
    source: Arc<AtomicU64>,
}

impl PartialEq for GenerationToken {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id && Arc::ptr_eq(&self.source, &other.source)
    }
}

impl Eq for GenerationToken {}

impl Hash for GenerationToken {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.id.hash(state);
        Arc::as_ptr(&self.source).hash(state);
    }
}

impl GenerationToken {
    #[inline]
    #[must_use]
    pub const fn id(&self) -> u64 {
        self.id
    }

    /// Zero-argument check against the token's authority counter.
    #[inline]
    #[must_use]
    pub fn is_current(&self) -> bool {
        self.source.load(Ordering::Relaxed) == self.id
    }

    /// Zero-argument check for staleness.
    #[inline]
    #[must_use]
    pub fn is_stale(&self) -> bool {
        !self.is_current()
    }

    /// Idiomatic early return in loops via the `?` operator.
    #[inline]
    pub fn check(&self) -> Result<(), StaleGenerationError> {
        if self.is_current() {
            Ok(())
        } else {
            Err(StaleGenerationError)
        }
    }
}

/// Structurally Unservable Cache Container: cannot yield data if stale.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GenerationKeyed<T> {
    token: GenerationToken,
    pub data: T,
}

impl<T> GenerationKeyed<T> {
    pub fn new(token: &GenerationToken, data: T) -> Self {
        Self {
            token: token.clone(),
            data,
        }
    }

    #[inline]
    #[must_use]
    pub fn generation(&self) -> u64 {
        self.token.id()
    }

    #[inline]
    #[must_use]
    pub fn token(&self) -> &GenerationToken {
        &self.token
    }

    #[must_use]
    pub fn get(&self, current: &GenerationToken) -> Option<&T> {
        if self.token == *current && current.is_current() {
            Some(&self.data)
        } else {
            None
        }
    }

    pub fn into_inner(self) -> T {
        self.data
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_generation_source_and_self_checking_token() {
        let source = GenerationSource::new(0);
        let token0 = source.token();
        assert_eq!(token0.id(), 0);

        assert!(token0.is_current());
        assert!(!token0.is_stale());
        assert!(token0.check().is_ok());

        let token1 = source.bump();
        assert_eq!(token1.id(), 1);
        assert_eq!(source.raw(), 1);

        assert!(token0.is_stale());
        assert!(!token0.is_current());
        assert!(matches!(token0.check(), Err(StaleGenerationError)));

        assert!(token1.is_current());
        assert!(!token1.is_stale());
        assert!(token1.check().is_ok());

        assert_ne!(token0, token1);
    }

    #[test]
    fn test_generation_keyed() {
        let source = GenerationSource::new(42);
        let token = source.token();
        let keyed = GenerationKeyed::new(&token, "payload".to_string());

        assert_eq!(keyed.get(&token), Some(&"payload".to_string()));

        let stale_token = source.bump();
        assert_eq!(keyed.get(&stale_token), None);

        assert_eq!(keyed.into_inner(), "payload");
    }

    #[test]
    #[allow(clippy::mutable_key_type)]
    fn test_tokens_from_distinct_sources_never_equal() {
        let source_a = GenerationSource::new(0);
        let source_b = GenerationSource::new(0);

        let token_a = source_a.token();
        let token_b = source_b.token();

        assert_eq!(token_a.id(), 0);
        assert_eq!(token_b.id(), 0);
        assert_ne!(
            token_a, token_b,
            "Tokens from distinct sources must not compare equal"
        );

        let mut set = std::collections::HashSet::new();
        set.insert(token_a.clone());
        assert!(!set.contains(&token_b));
    }

    #[test]
    fn test_generation_keyed_authority_identity_and_staleness() {
        let source_a = GenerationSource::new(10);
        let source_b = GenerationSource::new(10);

        let token_a = source_a.token();
        let token_b = source_b.token();

        let keyed = GenerationKeyed::new(&token_a, "data-a".to_string());
        assert_eq!(keyed.generation(), 10);
        assert_eq!(keyed.token(), &token_a);

        // Rejects token from distinct authority despite identical numeric ID
        assert_eq!(keyed.get(&token_b), None);

        // Serves data for current authoring token
        assert_eq!(keyed.get(&token_a), Some(&"data-a".to_string()));

        // When authoring authority advances, both original token and new token fail to serve
        let token_a_next = source_a.bump();
        assert_eq!(keyed.get(&token_a), None, "Old token is now stale");
        assert_eq!(
            keyed.get(&token_a_next),
            None,
            "New token ID does not match cache generation"
        );
    }
}
