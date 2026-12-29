//! Tiny parallel write helpers for disjoint-index scatter inside Rayon closures.

#[cfg(not(target_arch = "wasm32"))]
pub(super) struct SendPtr<T>(pub *mut T);

#[cfg(not(target_arch = "wasm32"))]
unsafe impl<T> Send for SendPtr<T> {}

#[cfg(not(target_arch = "wasm32"))]
unsafe impl<T> Sync for SendPtr<T> {}

#[cfg(not(target_arch = "wasm32"))]
impl<T: Copy> SendPtr<T> {
    /// Read the slot at `index`. Caller guarantees no concurrent mutation of
    /// that slot for the lifetime of the returned copy.
    #[inline]
    pub(super) unsafe fn read(&self, index: usize) -> T {
        *self.0.add(index)
    }

    /// Write the slot at `index`. Caller guarantees `index` is disjoint from
    /// every other concurrently written index.
    #[inline]
    pub(super) unsafe fn write(&self, index: usize, value: T) {
        *self.0.add(index) = value;
    }
}
