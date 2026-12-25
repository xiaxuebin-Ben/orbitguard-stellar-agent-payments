// Create buyer + seller testnet accounts, fund them with Friendbot, write .env.
// Secrets go only into .env (gitignored) and are never printed.
import { writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { newKeypair, fundWithFriendbot, xlmBalance, ensureUsdcTrustline } from "../src/stellar.js";

if (existsSync(".env") && !process.argv.includes("--force")) {
  console.log(".env already exists — keeping existing accounts. Use --force to regenerate.");
  process.exit(0);
}

const buyer = newKeypair();
const seller = newKeypair();
console.log("Funding buyer  ", buyer.publicKey());
await fundWithFriendbot(buyer.publicKey());
console.log("Funding seller ", seller.publicKey());
await fundWithFriendbot(seller.publicKey());

writeFileSync(".env", [
  `BUYER_PUBLIC_KEY=${buyer.publicKey()}`,
  `BUYER_SECRET=${buyer.secret()}`,
  `SELLER_PUBLIC_KEY=${seller.publicKey()}`,
  `SELLER_SECRET=${seller.secret()}`,
  "PORT=4020",
  `REPORT_TOKEN=${randomBytes(16).toString("hex")}`,
  "",
].join("\n"));

// USDC trustlines so the seller can receive USDC path payments (and the
// buyer can receive USDC refunds). No faucet needed: buyers pay in XLM.
await ensureUsdcTrustline(buyer.secret());
await ensureUsdcTrustline(seller.secret());
console.log("USDC trustlines created for buyer + seller.");
console.log(`Buyer balance:  ${await xlmBalance(buyer.publicKey())} XLM`);
console.log(`Seller balance: ${await xlmBalance(seller.publicKey())} XLM`);
console.log("Wrote .env (secrets inside, gitignored — never commit it).");
