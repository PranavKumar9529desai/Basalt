use redb::TableDefinition;

pub const NAMED_WORKSPACES_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("named_workspaces");
