//! Shared deterministic LCG for graph layout seeding and multilevel jitter.

/// Deterministic LCG matching the repository's existing seed convention.
pub(super) struct Lcg(u32);

impl Lcg {
    pub(super) fn new(seed: u32) -> Self {
        Self(seed)
    }

    pub(super) fn next_unit(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.0 >> 8) as f32 / 16_777_216.0
    }

    pub(super) fn next_signed(&mut self) -> f32 {
        self.next_unit() * 2.0 - 1.0
    }
}
