pub mod error;
pub mod search_state;
pub mod suggest;
pub mod switcher;
pub mod tantivy;

pub use error::SearchError;
pub use search_state::{SearchState, SearchUpdate};
pub use suggest::{SuggestEntry, SuggestIndex, SuggestKind, SuggestMode, Suggestion};
