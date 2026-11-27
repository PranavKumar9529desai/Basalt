# Memory attribution — pkg-bench-25k-v4

- Binary: `/home/pranav/Projects/Basalt/apps/desktop/dist-packages/linux-unpacked/desktop`
- Vault: `/tmp/basalt-bench-vault-25k`
- Args: `--no-sandbox --remote-debugging-port=9230`
- Bench: all
- GC: true
- Tabs: 8; editors: 1
- JS heap: 111.1 / 112.4 MB used/total
- DOM: 3753 nodes, 8 docs, 1171 listeners

## Processes

| type | n | PSS | RSS | CPU (s) |
|---|---:|---:|---:|---:|
| renderer | 1 | 372.7 MB | 437.9 MB | 0.00 |
| node.mojom.NodeService | 1 | 207.5 MB | 279.6 MB | 0.00 |
| gpu | 1 | 136.0 MB | 250.4 MB | 0.00 |
| browser | 1 | 97.2 MB | 213.5 MB | 0.00 |
| network.mojom.NetworkService | 1 | 27.1 MB | 87.7 MB | 0.00 |
| zygote | 2 | 26.5 MB | 123.7 MB | 0.00 |

**Total:** 7 processes, **867.0 MB PSS**, 1392.9 MB RSS, 710.3 MB USS.

## Curve

Sampled every 2s: settle 5s → idle 5s → bench `all` → post-settle 5s → post window 5s (GC before idle and post).

| Phase | Processes | PSS mean | PSS peak | RSS mean | USS mean | CPU (s) |
|---|---:|---:|---:|---:|---:|---:|
| idle | 7 | 634.5 MB | 634.8 MB | 1148.5 MB | 484.9 MB | 4.65 |
| bench | 7 | 1657.1 MB | 5100.9 MB | 2180.7 MB | 1501.7 MB | 1082.83 |
| peak | 7 | 1650.6 MB | 5100.9 MB @446s | 2174.3 MB | 1495.2 MB | 1086.39 |
| post | 7 | 867.7 MB | 867.7 MB | 1393.4 MB | 711.1 MB | 1.45 |

## Largest processes

| pid | type | PSS | RSS | USS |
|---:|---|---:|---:|---:|
| 82678 | renderer | 372.7 MB | 437.9 MB | 342.4 MB |
| 82686 | node.mojom.NodeService | 207.5 MB | 279.6 MB | 187.3 MB |
| 82670 | gpu | 136.0 MB | 250.4 MB | 104.9 MB |
| 82624 | browser | 97.2 MB | 213.5 MB | 59.9 MB |
| 82672 | network.mojom.NetworkService | 27.1 MB | 87.7 MB | 14.0 MB |
| 82636 | zygote | 13.5 MB | 62.9 MB | 0.8 MB |
| 82635 | zygote | 13.1 MB | 60.8 MB | 0.8 MB |
