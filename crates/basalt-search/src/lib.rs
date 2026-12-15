pub mod error;
pub mod switcher;
pub use switcher::QuickSwitcherIndex as NucleoScorer;
pub mod search_state;
pub mod suggest;
pub mod tantivy;

pub use error::SearchError;
pub use search_state::{SearchState, SearchUpdate};
pub use suggest::{SuggestEntry, SuggestIndex, SuggestKind, SuggestMode, Suggestion};
pub use switcher::QuickSwitcherIndex;
