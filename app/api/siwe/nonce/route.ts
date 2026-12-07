import { NextRequest, NextResponse } from "next/server";
import { parseSlug, fetchRetry, osHeaders, SITE_URL } from "@/lib/opensea";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Get a SIWE nonce from OpenSea. OpenSea's nonce cookies are kept in
// our own httpOnly cookie so the verify step can send them back.
// The browser never sees them.
export async function POST(req: NextRequest) {
  let body: any;
  try { body = await req.json(); } catch { body = {}; }
  const slug = parseSlug(body.link || body.slug || "") || "opensea";
  try {
    const r = await fetchRetry(`${SITE_URL}/__api/auth/siwe/nonce`, {
      method: "POST",
      headers: osHeaders(slug),
    });
    if (!r.ok) throw new Error(`nonce HTTP ${r.status}`);
    const data: any = await r.json().catch(() => ({}));
    const nonce = typeof data === "string" ? data : data?.nonce;
    if (!nonce) throw new Error("no nonce");
    const setCookies =
      (r.headers as any).getSetCookie?.() ||
      (r.headers.get("set-cookie") ? [r.headers.get("set-cookie")] : []);
    const res = NextResponse.json({ nonce });
    res.cookies.set(
      "os_siwe_cookies",
      Buffer.from(JSON.stringify(setCookies)).toString("base64url"),
      { httpOnly: true, sameSite: "lax", path: "/", maxAge: 600 }
    );
    return res;
  } catch {
    return NextResponse.json({ error: "Could not start sign-in, please try again" }, { status: 502 });
  }
}
