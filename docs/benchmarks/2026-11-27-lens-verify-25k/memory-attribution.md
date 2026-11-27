# Memory attribution — lens-verify-25k

- Binary: `/home/pranav/Projects/Basalt/apps/desktop/dist-packages/linux-unpacked/desktop`
- Vault: `/tmp/opencode/basalt-bench-vault-t134`
- Args: `--no-sandbox --remote-debugging-port=9344`
- Bench: all
- GC: true
- Tabs: 7; editors: 1
- JS heap: 82.4 / 84.3 MB used/total
- DOM: 1594 nodes, 8 docs, 1022 listeners

## Processes

| type | n | PSS | RSS | CPU (s) |
|---|---:|---:|---:|---:|
| renderer | 1 | 313.3 MB | 368.1 MB | 0.00 |
| node.mojom.NodeService | 1 | 185.0 MB | 236.9 MB | 0.00 |
| gpu | 1 | 115.1 MB | 197.8 MB | 0.00 |
| browser | 1 | 61.3 MB | 151.6 MB | 0.00 |
| network.mojom.NetworkService | 1 | 19.8 MB | 64.0 MB | 0.00 |
| zygote | 2 | 17.1 MB | 84.8 MB | 0.00 |

**Total:** 7 processes, **711.5 MB PSS**, 1103.2 MB RSS, 595.5 MB USS.

## Largest processes

| pid | type | PSS | RSS | USS |
|---:|---|---:|---:|---:|
| 106140 | renderer | 313.3 MB | 368.1 MB | 290.3 MB |
| 106148 | node.mojom.NodeService | 185.0 MB | 236.9 MB | 174.3 MB |
| 106129 | gpu | 115.1 MB | 197.8 MB | 85.8 MB |
| 106063 | browser | 61.3 MB | 151.6 MB | 31.2 MB |
| 106133 | network.mojom.NetworkService | 19.8 MB | 64.0 MB | 12.4 MB |
| 106090 | zygote | 8.7 MB | 43.3 MB | 0.8 MB |
| 106091 | zygote | 8.4 MB | 41.6 MB | 0.7 MB |
