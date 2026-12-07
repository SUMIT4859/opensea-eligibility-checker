import { NextRequest, NextResponse } from "next/server";
import {
  parseSlug, isAddress, gql, fetchRetry, osHeaders, SITE_URL,
  SIWE_STATEMENT, COLLECTION_QUERY, ELIGIBILITY_QUERY, buildResult,
} from "@/lib/opensea";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Signed check: the user signed a SIWE message in their own wallet
// (signature only, no transaction, no gas, no private key).
// We verify it with OpenSea server-side, then run the eligibility
// query as that wallet. The OpenSea token never reaches the browser.
export async function POST(req: NextRequest) {
  let body: any;
  try { body = await req.json(); } catch { body = {}; }
  const slug = parseSlug(body.link || body.slug || "");
  const address = (body.address || "").trim();
  const { chainId, nonce, issuedAt, signature } = body;
  if (!slug) return NextResponse.json({ error: "Invalid OpenSea link" }, { status: 400 });
  if (!isAddress(address)) return NextResponse.json({ error: "Invalid wallet address" }, { status: 400 });
  if (!nonce || !issuedAt || !signature)
    return NextResponse.json({ error: "Missing signature, please sign again" }, { status: 400 });

  // Cookies OpenSea set at nonce time, stored by /api/siwe/nonce.
  let nonceCookies: string[] = [];
  try {
    const raw = req.cookies.get("os_siwe_cookies")?.value;
    if (raw) nonceCookies = JSON.parse(Buffer.from(raw, "base64url").toString());
  } catch { /* ignore */ }
  const cookieHeader = nonceCookies
    .map((c) => String(c).split(";")[0])
    .filter(Boolean)
    .join("; ");

  try {
    const verifyBody = {
      message: {
        domain: "opensea.io",
        address,
        statement: SIWE_STATEMENT,
        uri: SITE_URL,
        version: "1",
        chainId: String(chainId || 1),
        nonce,
        issuedAt,
        accountType: "Ethereum",
      },
      signature,
      chainArch: "EVM",
    };
    const vr = await fetchRetry(`${SITE_URL}/__api/auth/siwe/verify`, {
      method: "POST",
      headers: osHeaders(slug, cookieHeader ? { cookie: cookieHeader } : {}),
      body: JSON.stringify(verifyBody),
    });
    if (!vr.ok)
      return NextResponse.json(
        { error: "OpenSea sign-in failed, please sign again" },
        { status: 401 }
      );
    const setCookies: string[] =
      (vr.headers as any).getSetCookie?.() ||
      (vr.headers.get("set-cookie") ? [vr.headers.get("set-cookie") as string] : []);
    let accessToken = "";
    const authCookies: string[] = [];
    for (const c of [...nonceCookies, ...setCookies]) {
      const pair = String(c).split(";")[0];
      if (!pair.includes("=")) continue;
      authCookies.push(pair);
      if (pair.startsWith("access_token="))
        accessToken = pair.slice("access_token=".length);
    }
    const authHeaders: Record<string, string> = {};
    if (accessToken) authHeaders.authorization = `Bearer ${accessToken}`;
    if (authCookies.length) authHeaders.cookie = authCookies.join("; ");

    const meta = await gql(slug, "MintCollectionMetadata", COLLECTION_QUERY, { slug }, authHeaders);
    if (!meta?.data?.collectionBySlug && !meta?.data?.dropBySlug)
      return NextResponse.json({ error: "Collection or drop not found. Check the link." }, { status: 404 });
    const elig = await gql(
      slug, "DropEligibilityQuery", ELIGIBILITY_QUERY,
      { collectionSlug: slug, address }, authHeaders
    );
    const result = buildResult(slug, address, meta, elig, true);
    if (!result) return NextResponse.json({ error: "Collection or drop not found. Check the link." }, { status: 404 });
    const res = NextResponse.json(result);
    res.cookies.delete("os_siwe_cookies");
    return res;
  } catch (e: any) {
    if (e?.status === 429)
      return NextResponse.json({ error: "OpenSea is busy, wait a minute and try again" }, { status: 429 });
    return NextResponse.json({ error: "Check failed, please try again" }, { status: 502 });
  }
}
