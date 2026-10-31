#![deny(clippy::all)]

#[macro_use]
extern crate napi_derive;

mod commands;
mod state;

#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

#[napi]
pub fn init_app() -> napi::Result<String> {
    let _ = state::get_state();
    Ok("Basalt native engine initialized".to_string())
}

#[napi]
pub fn trim_memory() -> napi::Result<()> {
    state::trim_memory()
}

#[napi]
pub async fn invoke(command: String, payload: serde_json::Value) -> napi::Result<serde_json::Value> {
    commands::route_invoke(&command, payload).await
}

#[napi]
pub async fn invoke_binary(command: String, payload: serde_json::Value) -> napi::Result<napi::bindgen_prelude::Buffer> {
    commands::route_invoke_binary(&command, payload).await
}
