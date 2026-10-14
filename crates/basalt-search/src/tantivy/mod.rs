pub mod index;
mod schema;
mod scoped_query;
pub mod snippets;

pub use index::TantivyIndex;
pub use snippets::extract_file_matches;
