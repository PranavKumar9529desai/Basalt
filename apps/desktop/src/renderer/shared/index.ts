// This barrel is PURE: importing it must never execute registrations. The
// first-party command contributions are one declaration list in
// `shared/commands/firstPartyDeclarations.ts`, contributed from
// `app-shell/contributions.ts` (see CONVENTIONS §2.6).
export { registerBenchmarkEntries } from "./benchmarks/registrations";
