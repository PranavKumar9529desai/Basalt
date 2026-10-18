// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn main() {
    #[cfg(debug_assertions)]
    {
        // Guardrail 1: Background deadlock detector in debug builds
        std::thread::Builder::new()
            .name("deadlock-detector".into())
            .spawn(|| loop {
                std::thread::sleep(std::time::Duration::from_secs(3));
                let deadlocks = parking_lot::deadlock::check_deadlock();
                if !deadlocks.is_empty() {
                    eprintln!("!!! DEADLOCK DETECTED ({} thread cycles) !!!", deadlocks.len());
                    for (i, threads) in deadlocks.iter().enumerate() {
                        eprintln!("Deadlock #{i}:");
                        for t in threads {
                            eprintln!("  Thread ID: {:?}", t.thread_id());
                            eprintln!("{:#?}", t.backtrace());
                        }
                    }
                    panic!("Application aborted due to deadlock detection");
                }
            })
            .expect("failed to spawn deadlock detector thread");
    }

    tauri_lib::run()
}
