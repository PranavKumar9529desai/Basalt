# Basalt Plugin Pomodoro

Pomodoro timer — first-party showcase plugin (Phase 0). Proves the full
authoring surface end-to-end:

- commands (`pomodoro:start` / `stop` / `reset` via `ui::register-command`)
- settings (duration, sound on/off, persisted via `storage:kv`)
- events (timer tick notifications via `events::emit`)
- UI affordances (status bar, notices)

State lives in storage so a restart resumes the timer.

## Build & install

```bash
scripts/install-plugin.sh <vault> plugins/examples/pomodoro
```

Restart Basalt, then run a `pomodoro:*` command from the palette.
