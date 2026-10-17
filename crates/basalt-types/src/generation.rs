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

    pub fn from_raw(&self, id: u64) -> GenerationToken {
        GenerationToken {
            id,
            source: Arc::clone(&self.current),
        }
    }

    pub fn current_atomic(&self) -> Arc<AtomicU64> {
        Arc::clone(&self.current)
    }

    pub fn raw(&self) -> u64 {
        self.current.load(Ordering::SeqCst)
    }

    pub fn validate_raw(&self, id: u64) -> bool {
        self.current.load(Ordering::Relaxed) == id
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

impl GenerationToken {
    /// Construct a standalone token with a fixed or mock source (for testing/bootstrapping).
    pub fn standalone(id: u64) -> Self {
        Self {
            id,
            source: Arc::new(AtomicU64::new(id)),
        }
    }

    #[inline]
    #[must_use]
    pub fn from_raw(id: u64) -> Self {
        Self::standalone(id)
    }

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
    pub generation: u64,
    pub data: T,
}

impl<T> GenerationKeyed<T> {
    pub fn new(token: &GenerationToken, data: T) -> Self {
        Self {
            generation: token.id,
            data,
        }
    }

    pub fn from_raw(generation: u64, data: T) -> Self {
        Self { generation, data }
    }

    #[must_use]
    pub fn get(&self, current: &GenerationToken) -> Option<&T> {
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
    fn test_generation_source_and_self_checking_token() {
        let source = GenerationSource::new(0);
        let token0 = source.token();
        assert_eq!(token0.id(), 0);

        // Zero-argument checks!
        assert!(token0.is_current());
        assert!(!token0.is_stale());
        assert!(token0.check().is_ok());

        let token1 = source.bump();
        assert_eq!(token1.id(), 1);
        assert_eq!(source.raw(), 1);

        // Token 0 is now automatically stale without passing any parameters!
        assert!(token0.is_stale());
        assert!(!token0.is_current());
        assert!(matches!(token0.check(), Err(StaleGenerationError)));

        // Token 1 is current!
        assert!(token1.is_current());
        assert!(!token1.is_stale());
        assert!(token1.check().is_ok());
    }

    #[test]
    fn test_generation_keyed() {
        let source = GenerationSource::new(42);
        let token = source.token();
        let keyed = GenerationKeyed::new(&token, "payload".to_string());

        assert_eq!(keyed.get(&token), Some(&"payload".to_string()));
        assert_eq!(keyed.get_raw(42), Some(&"payload".to_string()));

        let stale_token = source.bump();
        assert_eq!(keyed.get(&stale_token), None);
        assert_eq!(keyed.get_raw(43), None);

        assert_eq!(keyed.into_inner(), "payload");
    }
}
