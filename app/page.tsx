"use client";

import { useState } from "react";

const SIWE_STATEMENT =
  "Click to sign in and accept the Platform Terms of Service " +
  "(https://opensea.io/tos) and Privacy Policy (https://opensea.io/privacy).";

type Stage = {
  uuid: string; label: string; stageType: string;
  startTime: string; endTime: string;
  status: "Upcoming" | "Live" | "Ended";
  isEligible: boolean | null; reason: string;
  maxPerWallet: number; quantityMinted: number;
  remaining: number | null; priceUnit: number; priceSymbol: string;
};
type Result = {
  collection: {
    name: string; slug: string; imageUrl: string | null;
    contractAddress: string | null; chain: string | null;
    chainId: number | null; totalSupply: number | null; maxSupply: number | null;
  };
  address: string; signedIn: boolean; quantityMinted: number;
  stages: Stage[];
};

function fmtTime(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const ist = d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  const utc = d.toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" });
  return `${ist} IST (${utc} UTC)`;
}
function fmtPrice(s: Stage) {
  if (!s.priceUnit) return "FREE";
  return `${Number(s.priceUnit.toFixed(8))} ${s.priceSymbol}`;
}

export default function Home() {
  const [link, setLink] = useState("");
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState<"" | "check" | "sign">("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  async function postJson(url: string, body: unknown) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || "Check failed, please try again");
    return data;
  }

  async function check() {
    setError(""); setResult(null); setLoading("check");
    try {
      setResult(await postJson("/api/check", { link, address }));
    } catch (e: any) { setError(e.message); }
    finally { setLoading(""); }
  }

  // Connect wallet + sign a SIWE message so OpenSea will reveal
  // allowlist eligibility. Signature only: no transaction, no gas,
  // and this site never sees a private key.
  async function connectAndSign() {
    setError(""); setLoading("sign");
    try {
      const eth = (window as any).ethereum;
      if (!eth) throw new Error("No wallet found. Open this page in MetaMask / Rabby browser, or install a wallet extension.");
      const accounts: string[] = await eth.request({ method: "eth_requestAccounts" });
      const addr = accounts?.[0];
      if (!addr) throw new Error("No wallet account selected");
      setAddress(addr);

      // First get collection info (for chain ID), then nonce, then sign.
      const info: Result = await postJson("/api/check", { link, address: addr });
      setResult(info);
      const chainId = info.collection.chainId || 1;
      const { nonce } = await postJson("/api/siwe/nonce", { link });
      const issuedAt = new Date().toISOString();
      const message =
        `opensea.io wants you to sign in with your Ethereum account:\n${addr}\n\n` +
        `${SIWE_STATEMENT}\n\nURI: https://opensea.io\nVersion: 1\nChain ID: ${chainId}\n` +
        `Nonce: ${nonce}\nIssued At: ${issuedAt}`;
      // Hex-encode the message: some wallets reject a plain-text
      // personal_sign, hex works in MetaMask, Rabby and most others.
      const hexMessage =
        "0x" +
        Array.from(new TextEncoder().encode(message))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      const signature: string = await eth.request({
        method: "personal_sign", params: [hexMessage, addr],
      });
      const signed: Result = await postJson("/api/check-signed", {
        link, address: addr, chainId, nonce, issuedAt, signature,
      });
      setResult(signed);
    } catch (e: any) {
      setError(e?.code === 4001
        ? "Signature was rejected or closed in your wallet. Tap Connect Wallet & Sign again and approve the sign message. It is free, no gas, no transaction."
        : e.message || "Sign-in failed");
    } finally { setLoading(""); }
  }

  const busy = loading !== "";
  const hasUnknown = result?.stages.some((s) => s.isEligible === null);

  return (
    <main>
      <h1>OpenSea Mint Eligibility Checker</h1>
      <p className="sub">
        Paste an OpenSea mint link and your wallet address to see which
        phase you are eligible for.
      </p>

      <label>OpenSea mint link</label>
      <input value={link} onChange={(e) => setLink(e.target.value)}
        placeholder="https://opensea.io/collection/..." autoCapitalize="off" />

      <label>Your wallet address</label>
      <input value={address} onChange={(e) => setAddress(e.target.value)}
        placeholder="0x..." autoCapitalize="off" />

      <button onClick={check} disabled={busy || !link || !address}>
        {loading === "check" ? "Checking..." : "Check Eligibility"}
      </button>
      <button className="secondary" onClick={connectAndSign} disabled={busy || !link}>
        {loading === "sign" ? "Waiting for wallet..." : "Connect Wallet & Sign to Check Allowlist"}
      </button>
      <p className="safety">
        Checker only. This site will never ask for your private key or seed
        phrase, and it cannot mint. Allowlist stages need a wallet signature
        because OpenSea only shows eligibility to the wallet owner — signing
        is free, no transaction and no gas. Your wallet popup will say
        "opensea.io wants you to sign in" — that is expected, it is the
        OpenSea sign-in message. Read it before approving: it should only
        be a sign-in message, never a transaction or approval.
      </p>

      {error && <div className="error">{error}</div>}

      {result && (
        <>
          <div className="collection">
            {result.collection.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={result.collection.imageUrl} alt="" />
            )}
            <div>
              <h2>{result.collection.name}</h2>
              <div className="meta">
                {result.collection.chain && <>Chain: {result.collection.chain} · </>}
                {result.collection.totalSupply != null && result.collection.maxSupply != null &&
                  <>Minted: {result.collection.totalSupply} / {result.collection.maxSupply} · </>}
                You minted: {result.quantityMinted}
              </div>
              {result.collection.contractAddress &&
                <div className="meta">{result.collection.contractAddress}</div>}
            </div>
          </div>

          {hasUnknown && !result.signedIn && (
            <div className="error" style={{ background: "#2b2a12", borderColor: "#6e6424", color: "#f2d060" }}>
              Allowlist stages below need sign-in. Tap
              "Connect Wallet &amp; Sign to Check Allowlist" with the wallet
              you want to check.
            </div>
          )}

          {result.stages.length === 0 && (
            <div className="error">This collection has no drop stages.</div>
          )}

          {result.stages.map((s) => (
            <div className="card" key={s.uuid}>
              <div className="top">
                <h3>{s.label}</h3>
                <span className={`badge ${s.status.toLowerCase()}`}>{s.status}</span>
              </div>
              <div className={`verdict ${s.isEligible === true ? "yes" : s.isEligible === false ? "no" : "unknown"}`}>
                {s.isEligible === true ? "✅ Eligible" : s.isEligible === false ? "❌ Not Eligible" : "🔒 Sign in to check"}
              </div>
              <div>{s.reason}</div>
              <div className="rows">
                Type: <b>{s.stageType}</b><br />
                Price: <b>{fmtPrice(s)}</b><br />
                Max per wallet: <b>{s.maxPerWallet}</b>
                {s.remaining != null && <> · Remaining for you: <b>{s.remaining}</b></>}<br />
                Starts: <b>{fmtTime(s.startTime)}</b><br />
                Ends: <b>{fmtTime(s.endTime)}</b>
              </div>
            </div>
          ))}
        </>
      )}

      <footer>
        Made by S R ·{" "}
        <a href="https://x.com/sumitxbt" target="_blank" rel="noopener noreferrer">
          @sumitxbt
        </a>
      </footer>
    </main>
  );
}
