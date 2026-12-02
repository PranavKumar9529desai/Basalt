# Memory attribution — flags-off-r1

- Binary: `/home/pranav/Projects/Basalt/apps/desktop/dist-packages/linux-unpacked/desktop`
- Vault: `/home/pranav/Projects/Basalt/target/prod-bench-vault`
- Args: `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --no-sandbox --remote-debugging-port=9222`
- Bench: none
- GC: true
- Tabs: 9; editors: 1
- JS heap: 19.6 / 20.5 MB used/total
- DOM: 975 nodes, 2 docs, 753 listeners

## Processes

| type | n | PSS | RSS | CPU (s) |
|---|---:|---:|---:|---:|
| gpu | 1 | 121.6 MB | 199.6 MB | 0.00 |
| renderer | 1 | 113.7 MB | 172.4 MB | 0.00 |
| browser | 1 | 111.4 MB | 219.5 MB | 0.00 |
| node.mojom.NodeService | 1 | 73.4 MB | 141.7 MB | 0.00 |
| network.mojom.NetworkService | 1 | 27.4 MB | 88.0 MB | 0.00 |
| zygote | 2 | 26.1 MB | 124.2 MB | 0.00 |

**Total:** 7 processes, **473.5 MB PSS**, 945.4 MB RSS, 319.3 MB USS.

## Largest processes

| pid | type | PSS | RSS | USS |
|---:|---|---:|---:|---:|
| 79394 | gpu | 121.6 MB | 199.6 MB | 91.2 MB |
| 79403 | renderer | 113.7 MB | 172.4 MB | 87.4 MB |
| 79348 | browser | 111.4 MB | 219.5 MB | 68.8 MB |
| 79411 | node.mojom.NodeService | 73.4 MB | 141.7 MB | 55.7 MB |
| 79396 | network.mojom.NetworkService | 27.4 MB | 88.0 MB | 14.5 MB |
| 79360 | zygote | 13.5 MB | 63.5 MB | 0.8 MB |
| 79359 | zygote | 12.6 MB | 60.7 MB | 0.8 MB |
