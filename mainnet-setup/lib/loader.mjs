/** The upgradeable loader, by hand: the CLI starts again from nothing when it is stopped, this goes on with the bytes that are missing. */
import { PublicKey, SYSVAR_CLOCK_PUBKEY, SYSVAR_RENT_PUBKEY, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import bs58 from "bs58";
import { allocateAt, point } from "./chain.mjs";
import { sha256 } from "./plan.mjs";
import { need, refuse, sleep } from "./words.mjs";

export const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
export const BUFFER_HEAD = 37, DATA_HEAD = 45, PROGRAM_SIZE = 36, CHUNK = 960;
const w = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: true }), r = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: false });
const ix = (keys, ...parts) => new TransactionInstruction({ programId: LOADER, keys, data: Buffer.concat(parts) }), u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
export const initBuffer = (buffer, authority) => ix([w(buffer), r(authority)], u32(0));
export const write = (buffer, authority, offset, bytes) => ix([w(buffer), r(authority, true)], u32(1), u32(offset), u64(bytes.length), bytes);
export const deploy = ({ payer, programData, program, buffer, authority, maxLen }) => ix([w(payer, true), w(programData), w(program), w(buffer), r(SYSVAR_RENT_PUBKEY), r(SYSVAR_CLOCK_PUBKEY), r(SystemProgram.programId), r(authority, true)], u32(2), u64(maxLen));
export const setAuthority = (programData, now, next) => ix([w(programData), r(now, true), r(next)], u32(4));
export const upgrade = ({ programData, program, buffer, spill, authority }) => ix([w(programData), w(program), w(buffer), w(spill), r(SYSVAR_RENT_PUBKEY), r(SYSVAR_CLOCK_PUBKEY), r(authority, true)], u32(3));
export const setBufferAuthority = (buffer, now, next) => ix([w(buffer), r(now, true), r(next)], u32(4));
export const closeBuffer = (buffer, to, authority) => ix([w(buffer), w(to), r(authority, true)], u32(5));
/** more room for a longer program; the program's owner signs (the older form without a signature is closed on newer clusters) */
export const extendChecked = ({ programData, program, authority, payer, more }) => ix([w(programData), w(program), r(authority, true), r(SystemProgram.programId), w(payer, true)], u32(9), u32(more));
export const extend = ({ programData, program, payer, more }) => ix([w(programData), w(program), r(SystemProgram.programId), w(payer, true)], u32(6), u32(more));

const keyAt = (b, o) => (b[o] === 1 ? new PublicKey(b.subarray(o + 1, o + 33)) : null);
export const parseBuffer = (a) => (a && a.owner.equals(LOADER) && a.data.length >= BUFFER_HEAD && a.data.readUInt32LE(0) === 1 ? { authority: keyAt(a.data, 4), bytes: a.data.subarray(BUFFER_HEAD) } : null);
export const parseProgram = (a) => (a && a.owner.equals(LOADER) && a.executable && a.data.length === PROGRAM_SIZE && a.data.readUInt32LE(0) === 2 ? { programData: new PublicKey(a.data.subarray(4, 36)) } : null);
export const parseProgramData = (a) => (a && a.owner.equals(LOADER) && a.data.length >= DATA_HEAD && a.data.readUInt32LE(0) === 3 ? { slot: a.data.readBigUInt64LE(4), authority: keyAt(a.data, 12), bytes: a.data.subarray(DATA_HEAD) } : null);
/** the program's bytes as they stand; what is longer than the file must be zeros */
export const hashOf = (bytes, length) => (bytes.length >= length && bytes.subarray(length).every((x) => x === 0) ? sha256(bytes.subarray(0, length)) : `${bytes.length} bytes that are not the file`);

/** Puts the missing bytes into the buffer. Safe to stop at any time: it reads what is there and sends only the rest. */
export async function fillBuffer({ sender, nodes, buffer, file, label, log, gapMs = 12, commitment = "confirmed" }) {
  const cu = 6_000, total = Math.ceil(file.length / CHUNK); let sentAll = 0;
  for (let round = 0; ; round++) {
    const now = parseBuffer(await nodes.get(buffer)); need(now && now.bytes.length === file.length, "used-name", `${label}: the upload account is not as it was made`);
    const miss = []; for (let i = 0; i < total; i++) { const at = i * CHUNK, part = file.subarray(at, at + CHUNK); if (Buffer.compare(now.bytes.subarray(at, at + part.length), part) !== 0) miss.push([at, part]); }
    if (miss.length === 0) return { writes: sentAll };
    if (round >= 12) refuse("upload-stuck", `${label}: ${miss.length} of ${total} pieces do not arrive`);
    log(`${label}: ${total - miss.length} of ${total} pieces are there, sending ${miss.length}`);
    const { blockhash } = await nodes.ask(0, "a blockhash", (c) => c.getLatestBlockhash(commitment)), sigs = [];
    for (const [n, [at, part]] of miss.entries()) {
      if (n > 0 && n % 400 === 0) break; // the blockhash gets old: look again
      const tx = sender.build([write(buffer, sender.key.publicKey, at, part)], [], blockhash, cu); sigs.push(bs58.encode(tx.signatures[0]));
      nodes.a.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 3 }).catch(() => {}); sentAll++; point(`piece ${label}`); await sleep(gapMs);
    }
    for (let i = 0; i < 24; i++) { await sleep(500); const last = (await nodes.ask(0, "signatures", (c) => c.getSignatureStatuses(sigs.slice(-200)))).value; if (last.every((x) => x && x.confirmationStatus !== "processed")) break; }
  }
}
export const makeBuffer = ({ payer, buffer, length, rent, has }) => [...allocateAt({ payer, at: buffer, space: BUFFER_HEAD + length, owner: LOADER, need: rent, has }), initBuffer(buffer, payer)];
