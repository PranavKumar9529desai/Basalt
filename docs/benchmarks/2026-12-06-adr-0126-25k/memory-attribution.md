# Memory attribution — adr-0126-note-open

- Binary: `/home/pranav/Projects/Basalt/apps/desktop/dist-packages/linux-unpacked/desktop`
- Vault: `/home/pranav/Projects/Basalt/target/bench-vault-25k`
- Args: `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --no-sandbox --remote-debugging-port=9222`
- Bench: note-open
- GC: true
- Tabs: 7; editors: 1
- JS heap: 53.8 / 55.6 MB used/total
- DOM: 1357 nodes, 3 docs, 873 listeners

## Processes

| type | n | PSS | RSS | CPU (s) |
|---|---:|---:|---:|---:|
| renderer | 1 | 212.8 MB | 272.2 MB | 0.00 |
| node.mojom.NodeService | 1 | 165.9 MB | 236.0 MB | 0.00 |
| gpu | 1 | 157.2 MB | 264.2 MB | 0.00 |
| browser | 1 | 84.8 MB | 179.8 MB | 0.00 |
| network.mojom.NetworkService | 1 | 26.0 MB | 85.1 MB | 0.00 |
| zygote | 2 | 25.1 MB | 120.5 MB | 0.00 |

**Total:** 7 processes, **671.7 MB PSS**, 1157.9 MB RSS, 533.5 MB USS.

## Largest processes

| pid | type | PSS | RSS | USS |
|---:|---|---:|---:|---:|
| 19954 | renderer | 212.8 MB | 272.2 MB | 186.2 MB |
| 19962 | node.mojom.NodeService | 165.9 MB | 236.0 MB | 147.5 MB |
| 19947 | gpu | 157.2 MB | 264.2 MB | 130.4 MB |
| 19906 | browser | 84.8 MB | 179.8 MB | 53.8 MB |
| 19949 | network.mojom.NetworkService | 26.0 MB | 85.1 MB | 14.1 MB |
| 19916 | zygote | 12.7 MB | 60.6 MB | 0.8 MB |
| 19915 | zygote | 12.4 MB | 59.9 MB | 0.8 MB |
