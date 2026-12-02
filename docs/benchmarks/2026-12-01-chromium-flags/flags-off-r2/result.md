# Memory attribution — flags-off-r2

- Binary: `/home/pranav/Projects/Basalt/apps/desktop/dist-packages/linux-unpacked/desktop`
- Vault: `/home/pranav/Projects/Basalt/target/prod-bench-vault`
- Args: `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --no-sandbox --remote-debugging-port=9222`
- Bench: none
- GC: true
- Tabs: 9; editors: 1
- JS heap: 19.5 / 20.2 MB used/total
- DOM: 982 nodes, 2 docs, 753 listeners

## Processes

| type | n | PSS | RSS | CPU (s) |
|---|---:|---:|---:|---:|
| gpu | 1 | 120.0 MB | 199.6 MB | 0.00 |
| browser | 1 | 112.6 MB | 221.0 MB | 0.00 |
| renderer | 1 | 109.8 MB | 168.7 MB | 0.00 |
| node.mojom.NodeService | 1 | 83.3 MB | 153.7 MB | 0.00 |
| network.mojom.NetworkService | 1 | 26.9 MB | 87.8 MB | 0.00 |
| zygote | 2 | 25.8 MB | 124.7 MB | 0.00 |

**Total:** 7 processes, **478.4 MB PSS**, 955.5 MB RSS, 323.7 MB USS.

## Largest processes

| pid | type | PSS | RSS | USS |
|---:|---|---:|---:|---:|
| 79994 | gpu | 120.0 MB | 199.6 MB | 88.9 MB |
| 79947 | browser | 112.6 MB | 221.0 MB | 70.4 MB |
| 80001 | renderer | 109.8 MB | 168.7 MB | 84.4 MB |
| 80009 | node.mojom.NodeService | 83.3 MB | 153.7 MB | 64.2 MB |
| 79996 | network.mojom.NetworkService | 26.9 MB | 87.8 MB | 14.2 MB |
| 79960 | zygote | 12.9 MB | 62.3 MB | 0.8 MB |
| 79959 | zygote | 12.9 MB | 62.4 MB | 0.8 MB |
