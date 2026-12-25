// Hash-chained receipt ledger (JSON Lines).
//
// Each entry commits to the previous entry's hash, so deleting or editing a
// past receipt breaks every later hash. Combined with the on-chain Stellar
// transaction hash inside each receipt, an auditor can verify both directions:
// ledger -> chain (did this payment really settle?) and chain -> ledger
// (is every settlement accounted for?).
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";

export function hashEntry(entry, prevHash) {
  const payload = JSON.stringify({ ...entry, prevHash });
  return createHash("sha256").update(payload).digest("hex");
}

export class Ledger {
  constructor(path) {
    this.path = path;
    this.entries = existsSync(path)
      ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
      : [];
  }

  get lastHash() {
    return this.entries.length ? this.entries[this.entries.length - 1].hash : "GENESIS";
  }

  append(entry) {
    const prevHash = this.lastHash;
    const full = { ...entry, prevHash, hash: hashEntry(entry, prevHash) };
    appendFileSync(this.path, JSON.stringify(full) + "\n");
    this.entries.push(full);
    return full;
  }

  hasTx(txHash) {
    return this.entries.some((e) => e.txHash === txHash);
  }

  verify() {
    let prevHash = "GENESIS";
    for (const [i, e] of this.entries.entries()) {
      const { hash, prevHash: storedPrev, ...rest } = e;
      if (storedPrev !== prevHash) return { ok: false, at: i, error: "prevHash mismatch" };
      if (hashEntry(rest, prevHash) !== hash) return { ok: false, at: i, error: "hash mismatch (entry edited?)" };
      prevHash = hash;
    }
    return { ok: true, entries: this.entries.length, head: prevHash };
  }
}
