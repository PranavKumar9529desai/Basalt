use super::analyzer::BASALT_EN_STEM;
use tantivy::schema::{
    Field, IndexRecordOption, Schema, TextFieldIndexing, TextOptions, FAST, STORED, STRING,
};

/// Field handles for the note index.
pub struct IndexFields {
    pub schema: Schema,
    pub path: Field,
    pub title: Field,
    pub body: Field,
    pub stored_body: Field,
    pub tag_path: Field,
    pub tag_leaf: Field,
    pub tag_text: Field,
    pub leaf_kind: Field,
    pub has_task: Field,
}

pub fn build_schema() -> IndexFields {
    let mut builder = Schema::builder();

    let indexed_text = TextOptions::default().set_indexing_options(
        TextFieldIndexing::default()
            .set_tokenizer(BASALT_EN_STEM)
            .set_index_option(IndexRecordOption::WithFreqsAndPositions),
    );
    let stored_text = indexed_text.clone().set_stored();
    let stored_only = TextOptions::default().set_stored();

    // STRING = each value is one raw term (no tokenizer), so multi-value
    // fields indexed through `add_text` become exact lookup keys. FAST makes
    // candidate-path lookups read a column instead of decompressing doc stores.
    let path = builder.add_text_field("path", STRING | STORED | FAST);
    let title = builder.add_text_field("title", stored_text);
    // `body` is indexed (tokenized/stemmed) but not stored: raw Markdown lives
    // in the vault/body cache and is loaded for top hits. `stored_body` carries
    // extracted searchable text for non-Markdown documents (PDF/Office/Canvas/
    // Drawing/structured notes) so their snippets stay self-contained.
    let body = builder.add_text_field("body", indexed_text);
    let stored_body = builder.add_text_field("stored_body", stored_only);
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
    // Frequencies drive BM25; positions are unnecessary for tag operands.
    let tag_text = builder.add_text_field(
        "tag_text",
        TextOptions::default().set_indexing_options(
            TextFieldIndexing::default()
                .set_tokenizer("basalt_tag")
                .set_index_option(IndexRecordOption::WithFreqs),
        ),
    );
    // Leaf kind is indexed as an exact STRING token and STORED, enabling
    // instant type-scoped queries (e.g. `:d` for drawings, `:c` for canvas, `:b` for boards).
    let leaf_kind = builder.add_text_field("leaf_kind", STRING | STORED);
    // `:t` scope: only notes with a checkbox task carry the "1" term; notes
    // without tasks omit the posting entirely instead of indexing "0".
    let has_task = builder.add_text_field("has_task", STRING);

    IndexFields {
        schema: builder.build(),
        path,
        title,
        body,
        stored_body,
        tag_path,
        tag_leaf,
        tag_text,
        leaf_kind,
        has_task,
    }
}
