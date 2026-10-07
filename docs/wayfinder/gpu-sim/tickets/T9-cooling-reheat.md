# T9: Cooling/Alpha Lifecycle, Reheating & Drag Pinning on GPU

- **Type**: grilling
- **Status**: closed
- **Blocked by**: T5

## Question

Where does the cooling alpha live (texture channel?), how does it decay, how do reheat/filter-subset changes re-heat the sim — AND how does drag work (`graphWorker.ts` pin → `set_position` + reheat = 1×1 `texSubImage2D` per drag frame + pinned channel in the state texture)?

## Resolution

Alpha lives as a CPU scalar uniform passed to the integrate pass (no texture channel); decays 0.99/step, sim stops at <0.03. Reheat = reset alpha to 1 (`GraphSim.reheat`). Drag pin = `texSubImage2D` of `(x,y,0,0)` into both state textures + reheat + dirty flag — the node sticks while dragging (WebGL equivalent of `graph_set_position` + reheat). Filter/local subset change = full `build()` (state re-uploaded, alpha reset).
