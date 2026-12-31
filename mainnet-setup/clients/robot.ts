// What the set-up needs of the price robot for SOL (percolator-oracle-keeper): its own reading of its settings file and its own check of the price set. Built by build-robot.sh into sol-robot.mjs.
export { checkSet, parseSettings, policyOf } from "@robot/src/lean/solprice/settings.ts";
export { parseRoot, parseSet } from "@robot/src/lean/pushfeed/client.ts";
