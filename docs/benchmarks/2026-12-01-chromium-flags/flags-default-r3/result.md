# Memory attribution — flags-default-r3

- Binary: `/home/pranav/Projects/Basalt/apps/desktop/dist-packages/linux-unpacked/desktop`
- Vault: `/home/pranav/Projects/Basalt/target/prod-bench-vault`
- Args: `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --no-sandbox --remote-debugging-port=9223`
- Bench: none
- GC: true
- Tabs: 9; editors: 1
- JS heap: 19.6 / 20.2 MB used/total
- DOM: 982 nodes, 2 docs, 753 listeners

## Processes

| type | n | PSS | RSS | CPU (s) |
|---|---:|---:|---:|---:|
| gpu | 1 | 128.9 MB | 202.4 MB | 0.00 |
| renderer | 1 | 114.5 MB | 172.1 MB | 0.00 |
| browser | 1 | 112.1 MB | 218.1 MB | 0.00 |
| node.mojom.NodeService | 1 | 83.7 MB | 153.4 MB | 0.00 |
| network.mojom.NetworkService | 1 | 27.2 MB | 88.0 MB | 0.00 |
| zygote | 2 | 26.6 MB | 123.7 MB | 0.00 |

**Total:** 7 processes, **493.1 MB PSS**, 957.7 MB RSS, 338.7 MB USS.

## Largest processes

| pid | type | PSS | RSS | USS |
|---:|---|---:|---:|---:|
| 82104 | gpu | 128.9 MB | 202.4 MB | 98.4 MB |
| 82114 | renderer | 114.5 MB | 172.1 MB | 89.7 MB |
| 82061 | browser | 112.1 MB | 218.1 MB | 70.2 MB |
| 82122 | node.mojom.NodeService | 83.7 MB | 153.4 MB | 64.8 MB |
| 82108 | network.mojom.NetworkService | 27.2 MB | 88.0 MB | 14.1 MB |
| 82072 | zygote | 13.5 MB | 62.8 MB | 0.8 MB |
| 82073 | zygote | 13.1 MB | 60.9 MB | 0.8 MB |
