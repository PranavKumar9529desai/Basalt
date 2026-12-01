# Memory attribution — flags-gpu-r2

- Binary: `/home/pranav/Projects/Basalt/apps/desktop/dist-packages/linux-unpacked/desktop`
- Vault: `/home/pranav/Projects/Basalt/target/prod-bench-vault`
- Args: `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --no-sandbox --remote-debugging-port=9222`
- Bench: none
- GC: true
- Tabs: 9; editors: 1
- JS heap: 19.5 / 20.2 MB used/total
- DOM: 952 nodes, 2 docs, 752 listeners

## Processes

| type | n | PSS | RSS | CPU (s) |
|---|---:|---:|---:|---:|
| browser | 1 | 1802.0 MB | 1950.3 MB | 0.00 |
| renderer | 1 | 104.3 MB | 165.1 MB | 0.00 |
| node.mojom.NodeService | 1 | 71.4 MB | 142.9 MB | 0.00 |
| zygote | 2 | 30.0 MB | 122.9 MB | 0.00 |
| network.mojom.NetworkService | 1 | 25.3 MB | 85.7 MB | 0.00 |

**Total:** 6 processes, **2032.8 MB PSS**, 2467.0 MB RSS, 1894.9 MB USS.

## Largest processes

| pid | type | PSS | RSS | USS |
|---:|---|---:|---:|---:|
| 81536 | browser | 1802.0 MB | 1950.3 MB | 1733.7 MB |
| 81589 | renderer | 104.3 MB | 165.1 MB | 81.4 MB |
| 81597 | node.mojom.NodeService | 71.4 MB | 142.9 MB | 55.1 MB |
| 81586 | network.mojom.NetworkService | 25.3 MB | 85.7 MB | 13.5 MB |
| 81548 | zygote | 17.3 MB | 61.4 MB | 10.5 MB |
| 81549 | zygote | 12.6 MB | 61.5 MB | 0.7 MB |
