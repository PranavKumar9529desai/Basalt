use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use parking_lot::RwLock;
use serde::Serialize;
use serde_json::Value;

pub type Listener = Arc<dyn Fn(&str, Value) + Send + Sync + 'static>;

#[derive(Default)]
pub struct Emitter {
    listeners: RwLock<Vec<(u64, Listener)>>,
    counter: AtomicU64,
}

impl Emitter {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn on(&self, listener: Listener) -> u64 {
        let id = self.counter.fetch_add(1, Ordering::Relaxed) + 1;
        self.listeners.write().push((id, listener));
        id
    }

    pub fn remove(&self, id: u64) {
        self.listeners.write().retain(|(i, _)| *i != id);
    }

    pub fn fire<T: Serialize>(&self, event: &str, payload: T) {
        let Ok(val) = serde_json::to_value(payload) else { return; };
        // Snapshot to isolate against mutations during iteration (matches packages/utils Emitter pattern)
        let snapshot: Vec<Listener> = self.listeners.read().iter().map(|(_, l)| Arc::clone(l)).collect();
        for listener in snapshot {
            listener(event, val.clone());
        }
    }
}

static GLOBAL_EMITTER: std::sync::LazyLock<Emitter> = std::sync::LazyLock::new(Emitter::new);

pub fn emitter() -> &'static Emitter {
    &GLOBAL_EMITTER
}

pub fn emit<T: Serialize>(event: &str, payload: T) {
    GLOBAL_EMITTER.fire(event, payload);
}
