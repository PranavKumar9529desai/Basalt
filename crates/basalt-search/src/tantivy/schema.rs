use tantivy::schema::{
    Field, IndexRecordOption, Schema, TextFieldIndexing, TextOptions, STORED, STRING,
};

/// Field handles for the note index.
pub struct IndexFields {
    pub schema: Schema,
    pub path: Field,
    pub title: Field,
    pub body: Field,
    pub tag_path: Field,
    pub tag_leaf: Field,
    pub tag_text: Field,
    pub leaf_kind: Field,
    pub has_task: Field,
}

pub fn build_schema() -> IndexFields {
    let mut builder = Schema::builder();

    let stored_text = TextOptions::default()
        .set_indexing_options(
            TextFieldIndexing::default()
                .set_tokenizer("en_stem")
                .set_index_option(IndexRecordOption::WithFreqsAndPositions),
        )
        .set_stored();

    // STRING = each value is one raw term (no tokenizer), so multi-value
    // fields indexed through `add_text` become exact lookup keys.
    let path = builder.add_text_field("path", STRING | STORED);
    let title = builder.add_text_field("title", stored_text.clone());
    let body = builder.add_text_field("body", stored_text);
    // Every tag contributes one term per ancestor path plus itself, so the
    // `tag:` subtree operand is a single exact lookup on `tag_path` and a
    // descendant lookup is a prefix of `a/b/` (ADR-109). Splitting tag text
    // through a tokenizer would destroy the separator instead.
    let tag_path = builder.add_text_field("tag_path", STRING);
    // Last segment of each tag; answers `tag:*/name` without a dictionary scan.
    let tag_leaf = builder.add_text_field("tag_leaf", STRING);
    // Plain words and regex still match tag text (typing `architecture` finds
    // `#architecture`, and `test` finds `#mainframe/test`), so this field keeps
    // the tokenized view while the two STRING fields above carry identity.
    let tag_text = builder.add_text_field(
        "tag_text",
        TextOptions::default().set_indexing_options(
            TextFieldIndexing::default()
                .set_tokenizer("basalt_tag")
                .set_index_option(IndexRecordOption::WithFreqsAndPositions),
        ),
    );
    // Leaf kind is indexed as an exact STRING token and STORED, enabling
    // instant type-scoped queries (e.g. `:d` for drawings, `:c` for canvas, `:b` for boards).
    let leaf_kind = builder.add_text_field("leaf_kind", STRING | STORED);
    // `:t` scope: "1" when the note body has at least one checkbox line.
    let has_task = builder.add_text_field("has_task", STRING);

    IndexFields {
        schema: builder.build(),
        path,
        title,
        body,
        tag_path,
        tag_leaf,
        tag_text,
        leaf_kind,
        has_task,
    }
}
