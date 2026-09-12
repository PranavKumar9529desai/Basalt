//! Drawing file format — re-exports from `basalt-drawing` crate.

pub use basalt_drawing::{
    create_drawing_file, is_drawing_content, parse_drawing_content, serialize_drawing_content,
    DrawingPayload, EMPTY_DRAWING_JSON,
};
pub use crate::core::fs::atomic_write_file;
