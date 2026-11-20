# Basalt Plugin Metrics

Event-driven word count & reading-time metrics — the read-only showcase plugin.

A pure observer: no commands, no `vault:write`. Subscribes to `vault:modify`
and `tick:second`, turns modified notes into a live status-bar line (word
count, estimated reading time at 200 WPM), and emits a `basalt.metrics:milestone`
event every 500 words. Probes the missing `vault:write` capability at init to
demonstrate the host's capability-gate denying a rogue write.

## Build & install

```bash
scripts/platform/install-plugin.sh <vault> apps/plugins/examples/metrics
```

Restart Basalt; the status bar shows the running count.
