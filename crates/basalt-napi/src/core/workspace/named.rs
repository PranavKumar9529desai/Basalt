use super::{WorkspaceDb, WorkspaceDbError};
use redb::{ReadableTable, TableDefinition};
use serde_json::Value;

pub const NAMED_WORKSPACES_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("named_workspaces");

impl WorkspaceDb {
    pub fn save_named_workspace(&self, name: &str, value: &Value) -> Result<(), WorkspaceDbError> {
        let encoded = serde_json::to_vec(value)?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(NAMED_WORKSPACES_TABLE)
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            table
                .insert(name, encoded.as_slice())
                .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(())
    }

    pub fn load_named_workspace(&self, name: &str) -> Result<Option<Value>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(NAMED_WORKSPACES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let Some(entry) = table
            .get(name)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
        else {
            return Ok(None);
        };
        let decoded = serde_json::from_slice(entry.value())?;
        Ok(Some(decoded))
    }

    pub fn list_named_workspaces(&self) -> Result<Vec<String>, WorkspaceDbError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(NAMED_WORKSPACES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut list = Vec::new();
        let entries = table
            .iter()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        for entry in entries {
            let (key, _) = entry.map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
            list.push(key.value().to_string());
        }
        list.sort();
        Ok(list)
    }

    pub fn delete_named_workspace(&self, name: &str) -> Result<bool, WorkspaceDbError> {
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let mut table = write_txn
            .open_table(NAMED_WORKSPACES_TABLE)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        let existed = table
            .remove(name)
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?
            .is_some();
        drop(table);
        write_txn
            .commit()
            .map_err(|error| WorkspaceDbError::Storage(error.to_string()))?;
        Ok(existed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn named_workspaces_crud() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("workspace.redb");
        let db = WorkspaceDb::open_or_create(&path).expect("open");

        assert_eq!(db.list_named_workspaces().unwrap(), Vec::<String>::new());

        let layout = serde_json::json!({
            "root": {"id": "p1", "type": "leaf"},
            "activePaneId": "p1"
        });
        db.save_named_workspace("writing", &layout)
            .expect("save named");
        db.save_named_workspace("coding", &layout)
            .expect("save named");

        let names = db.list_named_workspaces().expect("list named");
        assert_eq!(names, vec!["coding", "writing"]);

        let loaded = db
            .load_named_workspace("writing")
            .expect("load")
            .expect("exists");
        assert_eq!(loaded, layout);

        assert!(db.delete_named_workspace("writing").expect("delete"));
        assert_eq!(
            db.list_named_workspaces().expect("list named"),
            vec!["coding"]
        );
        assert!(!db.delete_named_workspace("writing").expect("delete absent"));
    }
}
