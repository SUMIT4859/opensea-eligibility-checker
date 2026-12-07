# OpenSea Mint Eligibility Checker

Checker only. Paste an OpenSea mint link + wallet address, see which
phase/stage that wallet is eligible for. No minting, no private keys,
no seed phrases, no database, no API key needed.

Made by S R · [@sumitxbt](https://x.com/sumitxbt)

## How it works

- `POST /api/check` — unauthenticated check: collection, stages,
  public-stage eligibility, quantity minted.
- `POST /api/siwe/nonce` + `POST /api/check-signed` — allowlist /
  signed stages. OpenSea only reveals allowlist eligibility to the
  wallet owner after SIWE sign-in (verified 2026-12-07: unauthenticated
  `DropEligibilityQuery` returns `accountStageEligibility: null`,
  `isEligible: null`, "Access denied / JWT_NOT_PROVIDED"). So the user
  connects their wallet and signs a message in the browser (signature
  only, no transaction, no gas), the server verifies it with OpenSea
  and runs the eligibility query as that wallet. A user can therefore
  only check their own connected wallet for allowlist stages.
- A failed / rate-limited check is shown as "Check failed", never as
  "Not eligible". Unknown stages are shown as "Sign in to check".

## Run locally

```bash
npm install
npm run dev
# open http://localhost:3000
```

## Deploy on Vercel

1. Push this folder to a GitHub repo.
2. Go to vercel.com → Add New → Project → import the repo.
3. Framework preset: Next.js (auto-detected). No env vars needed.
4. Deploy. Done — share the Vercel link with your friends.

## Test it

- Link: `https://opensea.io/collection/the-pandons`
- Any wallet address → stages list, public stage result, allowlist
  stages show "Sign in to check".
- Connect Wallet & Sign with a wallet that was on an allowlist →
  that stage shows Eligible / Not Eligible with remaining count.
