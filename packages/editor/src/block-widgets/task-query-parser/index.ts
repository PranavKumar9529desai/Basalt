// Parses each line of a ```tasks block into engine filters/sorts/groups/limit
// plus frontend display options (ADR-040 §4.2). Filters are AND-combined.
// Multiple instructions may share a single line ("not done limit 20") — a
// friendly superset of Obsidian Tasks' one-instruction-per-line grammar;
// value-consuming filters stay greedy ("tags include #work #urgent" is one).

export { parseDate } from "./dates";
export { splitInstructionChunks, splitInstructions } from "./chunking";
export { parseTaskQuery } from "./parse";
