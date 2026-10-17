//! Configurable relevance weights and tuning parameters for Tantivy search.
//!
//! Centralized so that exact match bonuses, prefix ratios, phrase boosts, and
//! length normalization can be tuned or customized without editing query internals.

/// Exact whole-term match boost on the note title (highest priority).
pub const EXACT_TITLE_BOOST: f32 = 14.0;

/// Prefix / search-as-you-type boost on the note title.
/// Enforces the Field Dominance Rule: a Title match (even prefix) outranks a body match.
pub const PREFIX_TITLE_BOOST: f32 = 6.0;

/// Exact whole-term match boost on the note body.
pub const EXACT_BODY_BOOST: f32 = 2.5;

/// Prefix / search-as-you-type boost on the note body.
pub const PREFIX_BODY_BOOST: f32 = 1.0;

/// Exact multi-word contiguous phrase boost on the note title.
pub const PHRASE_TITLE_BOOST: f32 = 12.0;

/// Exact multi-word contiguous phrase boost on the note body.
pub const PHRASE_BODY_BOOST: f32 = 4.0;

/// Maximum slop (word distance) allowed in phrase matching (allows 1 intervening word).
pub const PHRASE_SLOP: u32 = 1;

/// Tuned BM25 document length normalization for knowledge notes.
/// Default BM25 uses 0.75 which over-penalizes long notes; 0.45 ensures comprehensive
/// guides and long journal notes rank fairly against short stubs.
pub const BM25_B: f32 = 0.45;

/// BM25 term frequency saturation parameter.
pub const BM25_K1: f32 = 1.2;
