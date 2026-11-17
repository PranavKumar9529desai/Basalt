# Tag ADRs

| ADR | Decision |
|---|---|
| [108](108-tag-identity-and-canonical-key.md) | Tag identity: `basalt-types::tag` owns the charset; `TagKey` is NFC-normalized, lowercase identity; a path is a view over the key |
| [109](109-tag-query-grammar-and-index-schema.md) | One `tag:` operator with subtree/descendants/leaf patterns; four index fields replace the single split-by-punctuation field |
