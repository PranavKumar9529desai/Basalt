# Memory attribution — flags-default-r2

- Binary: `/home/pranav/Projects/Basalt/apps/desktop/dist-packages/linux-unpacked/desktop`
- Vault: `/home/pranav/Projects/Basalt/target/prod-bench-vault`
- Args: `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --no-sandbox --remote-debugging-port=9222`
- Bench: none
- GC: true
- Tabs: 9; editors: 1
- JS heap: 19.6 / 20.5 MB used/total
- DOM: 983 nodes, 2 docs, 753 listeners

## Processes

| type | n | PSS | RSS | CPU (s) |
|---|---:|---:|---:|---:|
| gpu | 1 | 123.4 MB | 202.4 MB | 0.00 |
| renderer | 1 | 113.7 MB | 172.6 MB | 0.00 |
| browser | 1 | 110.2 MB | 218.5 MB | 0.00 |
| node.mojom.NodeService | 1 | 81.9 MB | 152.0 MB | 0.00 |
| network.mojom.NetworkService | 1 | 26.7 MB | 88.0 MB | 0.00 |
| zygote | 2 | 26.3 MB | 126.1 MB | 0.00 |

**Total:** 7 processes, **482.3 MB PSS**, 959.6 MB RSS, 327.7 MB USS.

## Largest processes

| pid | type | PSS | RSS | USS |
|---:|---|---:|---:|---:|
| 80821 | gpu | 123.4 MB | 202.4 MB | 92.5 MB |
| 80829 | renderer | 113.7 MB | 172.6 MB | 88.0 MB |
| 80772 | browser | 110.2 MB | 218.5 MB | 67.9 MB |
| 80837 | node.mojom.NodeService | 81.9 MB | 152.0 MB | 63.6 MB |
| 80823 | network.mojom.NetworkService | 26.7 MB | 88.0 MB | 14.1 MB |
| 80787 | zygote | 13.3 MB | 63.3 MB | 0.8 MB |
| 80786 | zygote | 13.1 MB | 62.8 MB | 0.8 MB |
