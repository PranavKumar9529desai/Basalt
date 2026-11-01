use std::ops::Deref;

#[derive(Clone, Copy)]
pub struct State<'r, T: ?Sized>(pub &'r T);

impl<'r, T: ?Sized> Deref for State<'r, T> {
    type Target = T;
    #[inline]
    fn deref(&self) -> &Self::Target {
        self.0
    }
}

impl<'r, T> State<'r, T> {
    #[inline]
    pub fn inner(&self) -> &T {
        self.0
    }
}
