/**
 * May this run on this chain? A practice chain on this computer: yes. Everything else, mainnet first of all: only with an approval file that a person wrote,
 * for this plan, this chain and this day, that names the most SOL and USDC it may cost. This script never writes one.
 */
import { readFileSync } from "node:fs";
import { GENESIS } from "./plan.mjs";
import { need, refuse, sol, usd } from "./words.mjs";

const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])$/;
export const isPractice = (genesis, urls) => !Object.values(GENESIS).includes(genesis) && urls.every((u) => { try { return LOCAL.test(new URL(u).hostname); } catch { return false; } });
export const APPROVES = "percolator set-up";

/** `text`: what the file says. Throws, or returns what may be spent. */
export function checkApproval(text, { hash, genesis, today, costLamports, costUsdc }) {
  let a; try { a = JSON.parse(text); } catch { refuse("approval-unreadable", "the approval file is not JSON"); }
  need(a && a.approves === APPROVES, "approval-wrong", `the approval must say "approves": "${APPROVES}"`);
  need(typeof a.by === "string" && a.by.trim().length > 1, "approval-wrong", "the approval names nobody (\"by\")");
  need(a.chain === genesis, "approval-other-chain", `the approval is for chain ${a.chain}, this is ${genesis}`);
  need(a.plan === hash, "approval-other-plan", `the approval is for plan ${a.plan}, this is ${hash}`);
  need(/^\d{4}-\d\d-\d\d$/.test(a.date ?? ""), "approval-no-date", "the approval names no date (YYYY-MM-DD, UTC)");
  need(a.date === today, "approval-other-day", `the approval is for ${a.date}, today is ${today} (UTC)`);
  need(typeof a.costSol === "number" && Number.isFinite(a.costSol) && a.costSol > 0 && typeof a.costUsdc === "number" && Number.isFinite(a.costUsdc) && a.costUsdc >= 0, "approval-no-cost", "the approval names no cost (costSol and costUsdc, numbers)");
  const most = BigInt(Math.floor(a.costSol * 1e9)), mostUsdc = BigInt(Math.floor(a.costUsdc * 1e6));
  need(costLamports <= most, "approval-too-little", () => `the set-up costs up to ${sol(costLamports)}, the approval allows ${sol(most)}`);
  need(costUsdc <= mostUsdc, "approval-too-little", () => `the set-up moves ${usd(costUsdc)} USDC, the approval allows ${usd(mostUsdc)}`);
  return { by: a.by.trim(), date: a.date, most, mostUsdc };
}
export function gate({ genesis, urls, approvalPath, hash, costLamports, costUsdc, today = new Date().toISOString().slice(0, 10), alwaysAsk = false }) {
  if (!alwaysAsk && isPractice(genesis, urls)) return { practice: true };
  const where = genesis === GENESIS.mainnet ? "MAINNET" : `a chain that is not a practice chain on this computer (${genesis})`;
  if (!approvalPath) refuse("no-approval", `This is ${where}. It runs only with --approval FILE: a file that the owner wrote, that names this plan, today's date and the cost. Nothing was sent.`);
  let text; try { text = readFileSync(approvalPath, "utf8"); } catch { refuse("no-approval", `This is ${where}, and there is no approval file at ${approvalPath}. Nothing was sent.`); }
  return { practice: false, ...checkApproval(text, { hash, genesis, today, costLamports, costUsdc }) };
}
