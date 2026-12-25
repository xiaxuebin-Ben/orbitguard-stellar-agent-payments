import { Ledger } from "../src/ledger.js";
const path = process.argv[2] || process.env.LEDGER_PATH || "data/receipts.jsonl";
const result = new Ledger(path).verify();
console.log(JSON.stringify({ path, ...result }, null, 2));
process.exit(result.ok ? 0 : 1);
