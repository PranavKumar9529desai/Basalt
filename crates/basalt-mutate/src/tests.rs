use crate::*;
use basalt_types::TypedValue;

fn set_op(value: TypedValue) -> PropertyMutationOp {
    PropertyMutationOp::Set { value }
}

fn mutate_row_property_guarded_with_target(
    input: &str,
    row_id: &str,
    property: &str,
    op: &PropertyMutationOp,
    expected_line: Option<&str>,
    target: Option<PropertyTarget>,
) -> Result<NotePropertyEdit, MutatorError> {
    mutate_row_property_request(
        input,
        &RowPropertyRequest {
            row_id,
            property,
            op,
            expected_line,
            target,
        },
    )
}

mod batch;
mod frontmatter;
mod inline;
mod inline_ops;
mod task_grammar;
mod task_inline;
