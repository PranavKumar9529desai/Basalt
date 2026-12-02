# Memory attribution — flags-gpu-r3

- Binary: `/home/pranav/Projects/Basalt/apps/desktop/dist-packages/linux-unpacked/desktop`
- Vault: `/home/pranav/Projects/Basalt/target/prod-bench-vault`
- Args: `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --no-sandbox --remote-debugging-port=9224`
- Bench: none
- GC: true
- Tabs: 9; editors: 1
- JS heap: 19.7 / 20.8 MB used/total
- DOM: 956 nodes, 2 docs, 752 listeners

## Processes

| type | n | PSS | RSS | CPU (s) |
|---|---:|---:|---:|---:|
| browser | 1 | 4160.4 MB | 4261.1 MB | 0.00 |
| renderer | 1 | 117.6 MB | 172.7 MB | 0.00 |
| node.mojom.NodeService | 1 | 86.5 MB | 155.5 MB | 0.00 |
| zygote | 2 | 32.6 MB | 126.4 MB | 0.00 |
| network.mojom.NetworkService | 1 | 28.2 MB | 87.5 MB | 0.00 |

**Total:** 6 processes, **4425.4 MB PSS**, 4803.3 MB RSS, 4306.4 MB USS.

## Largest processes

| pid | type | PSS | RSS | USS |
|---:|---|---:|---:|---:|
| 82541 | browser | 4160.4 MB | 4261.1 MB | 4124.4 MB |
| 82604 | renderer | 117.6 MB | 172.7 MB | 90.4 MB |
| 82612 | node.mojom.NodeService | 86.5 MB | 155.5 MB | 66.3 MB |
| 82600 | network.mojom.NetworkService | 28.2 MB | 87.5 MB | 14.1 MB |
| 82560 | zygote | 18.6 MB | 63.2 MB | 10.5 MB |
| 82561 | zygote | 14.0 MB | 63.2 MB | 0.8 MB |
