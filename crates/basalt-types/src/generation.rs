//! Shared generation tracking and capability primitives (ADR-065).
//!
//! Separates the generation counter authority (`GenerationSource`) from
//! consumer capability tokens (`GenerationToken`) and unservable cache
//! containers (`GenerationKeyed`).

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
        }
    }

    pub fn bump(&self) -> GenerationToken {
        let next = self.current.fetch_add(1, Ordering::SeqCst) + 1;
        GenerationToken { id: next }
    }

    pub fn current_atomic(&self) -> Arc<AtomicU64> {
        Arc::clone(&self.current)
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
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
pub struct GenerationToken {
    id: u64,
}

impl GenerationToken {
    /// Construct a token for internal testing or bootstrapping.
    pub const fn from_raw(id: u64) -> Self {
        Self { id }
    }

    #[inline]
    #[must_use]
    pub const fn id(self) -> u64 {
        self.id
    }

    #[inline]
    #[must_use]
    pub fn is_current(self, source: &AtomicU64) -> bool {
        source.load(Ordering::Relaxed) == self.id
    }

    #[inline]
    #[must_use]
    pub fn is_stale(self, source: &AtomicU64) -> bool {
        !self.is_current(source)
    }

    /// Idiomatic early return in loops via the `?` operator.
    #[inline]
    pub fn check(self, source: &AtomicU64) -> Result<(), StaleGenerationError> {
        if self.is_current(source) {
            Ok(())
        } else {
            Err(StaleGenerationError)
        }
    }
}

/// Structurally Unservable Cache Container: cannot yield data if stale.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GenerationKeyed<T> {
    pub generation: u64,
    pub data: T,
}

impl<T> GenerationKeyed<T> {
    pub fn new(token: GenerationToken, data: T) -> Self {
        Self {
            generation: token.id,
            data,
        }
    }

    pub fn from_raw(generation: u64, data: T) -> Self {
        Self { generation, data }
    }

    #[must_use]
    pub fn get(&self, current: GenerationToken) -> Option<&T> {
        if self.generation == current.id {
            Some(&self.data)
        } else {
            None
        }
    }

    #[must_use]
    pub fn get_raw(&self, current_generation: u64) -> Option<&T> {
        if self.generation == current_generation {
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
    fn test_generation_source_and_token() {
        let source = GenerationSource::new(0);
        let token0 = source.token();
        assert_eq!(token0.id(), 0);

        let atomic = source.current_atomic();
        assert!(token0.is_current(&atomic));
        assert!(!token0.is_stale(&atomic));
        assert!(token0.check(&atomic).is_ok());

        let token1 = source.bump();
        assert_eq!(token1.id(), 1);
        assert_eq!(source.raw(), 1);

        assert!(token0.is_stale(&atomic));
        assert!(!token0.is_current(&atomic));
        assert!(matches!(token0.check(&atomic), Err(StaleGenerationError)));

        assert!(token1.is_current(&atomic));
        assert!(!token1.is_stale(&atomic));
        assert!(token1.check(&atomic).is_ok());
    }

    #[test]
    fn test_generation_keyed() {
        let token = GenerationToken::from_raw(42);
        let keyed = GenerationKeyed::new(token, "payload".to_string());

        assert_eq!(keyed.get(token), Some(&"payload".to_string()));
        assert_eq!(keyed.get_raw(42), Some(&"payload".to_string()));

        let stale_token = GenerationToken::from_raw(43);
        assert_eq!(keyed.get(stale_token), None);
        assert_eq!(keyed.get_raw(43), None);

        assert_eq!(keyed.into_inner(), "payload");
    }
}
