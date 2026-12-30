/**
 * The open plug: how a phone rings is not chosen yet. This one calls nobody; it writes down that it would have rung.
 * A real one is a file like this with the same two calls, named in watch.json as "plug":
 *   ring({ id, title, text, since, rings })  -> a receipt (anything that JSON can hold), throws when it could not ring
 *   answered(receipt)                        -> who answered, or null        (leave it out when the service cannot say)
 */
import { appendFileSync } from "node:fs";
import { join } from "node:path";

export default function plug({ dir }) {
  return {
    async ring(a) {
      appendFileSync(join(dir, "rings.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), ...a })}\n`, { mode: 0o600 });
      console.log(`WOULD RING [${a.id}] #${a.rings} ${a.title}\n  ${a.text}\n  answer: node answer.mjs ${a.id} --state ${dir} --by NAME`);
      return null;
    },
  };
}
