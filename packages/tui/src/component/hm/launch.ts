// Inside nami the page is opened from the chat, not from a command line: nami's own flags (-c, -n, --dir ...) mean
// other things, so there is no launch place here. (helmsman itself reads `--context -n -c`; see ot/src/launch.ts.)
export type Launch = { context?: string; namespace?: string; command?: string; write?: boolean }
export const launch: Launch = {}
