use serde_json::Value;

use super::{WorkspaceDb, ONBOARDING_STATE_TABLE};

#[derive(Debug, thiserror::Error)]
pub enum OnboardingStateError {
    #[error("workspace onboarding-state database error: {0}")]
    Storage(String),
    #[error("workspace onboarding-state serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
}

impl WorkspaceDb {
    pub fn load_onboarding_state(
        &self,
        key: &str,
    ) -> Result<Option<Value>, OnboardingStateError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|error| OnboardingStateError::Storage(error.to_string()))?;
        let table = read_txn
            .open_table(ONBOARDING_STATE_TABLE)
            .map_err(|error| OnboardingStateError::Storage(error.to_string()))?;
        table
            .get(key)
            .map_err(|error| OnboardingStateError::Storage(error.to_string()))?
            .map(|entry| serde_json::from_slice(entry.value()).map_err(OnboardingStateError::from))
            .transpose()
    }

    pub fn save_onboarding_state(
        &self,
        key: &str,
        value: &Value,
    ) -> Result<(), OnboardingStateError> {
        let encoded = serde_json::to_vec(value)?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| OnboardingStateError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(ONBOARDING_STATE_TABLE)
                .map_err(|error| OnboardingStateError::Storage(error.to_string()))?;
            table
                .insert(key, encoded.as_slice())
                .map_err(|error| OnboardingStateError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| OnboardingStateError::Storage(error.to_string()))?;
        Ok(())
    }

    pub fn remove_onboarding_state(&self, key: &str) -> Result<(), OnboardingStateError> {
        let write_txn = self
            .db
            .begin_write()
            .map_err(|error| OnboardingStateError::Storage(error.to_string()))?;
        {
            let mut table = write_txn
                .open_table(ONBOARDING_STATE_TABLE)
                .map_err(|error| OnboardingStateError::Storage(error.to_string()))?;
            table
                .remove(key)
                .map_err(|error| OnboardingStateError::Storage(error.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|error| OnboardingStateError::Storage(error.to_string()))?;
        Ok(())
    }
}
