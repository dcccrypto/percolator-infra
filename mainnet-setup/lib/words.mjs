/** A refusal: said in plain words, and nothing was sent after it. `code` names it for tests and for the rehearsal. */
export class Refused extends Error { constructor(code, text) { super(text); this.name = "Refused"; this.code = code; } }
/** The run has to wait for a person or a robot; run it again later. */
export class Waiting extends Error { constructor(code, text) { super(text); this.name = "Waiting"; this.code = code; } }
export const refuse = (code, text) => { throw new Refused(code, text); };
export const need = (yes, code, text) => { if (!yes) refuse(code, typeof text === "function" ? text() : text); };
export const sol = (lamports) => `${(Number(lamports) / 1e9).toFixed(6)} SOL`;
export const usd = (atoms) => `${(Number(atoms) / 1e6).toFixed(2)}`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** an address of a node without the key that may stand in it */
export const hostOf = (url) => { try { return new URL(url).host; } catch { return "not an address"; } };
