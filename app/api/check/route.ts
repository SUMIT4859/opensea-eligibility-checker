import { NextRequest, NextResponse } from "next/server";
import {
  parseSlug, isAddress, gql, COLLECTION_QUERY, ELIGIBILITY_QUERY, buildResult,
} from "@/lib/opensea";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Unauthenticated check: collection, stages, public-stage eligibility,
// quantity minted. Signed/allowlist stages come back as unknown
// (isEligible: null) because OpenSea requires SIWE sign-in for those.
export async function POST(req: NextRequest) {
  let body: any;
  try { body = await req.json(); } catch { body = {}; }
  const slug = parseSlug(body.link || body.slug || "");
  const address = (body.address || "").trim();
  if (!slug) return NextResponse.json({ error: "Invalid OpenSea link" }, { status: 400 });
  if (!isAddress(address)) return NextResponse.json({ error: "Invalid wallet address" }, { status: 400 });

  try {
    const meta = await gql(slug, "MintCollectionMetadata", COLLECTION_QUERY, { slug });
    if (!meta?.data?.collectionBySlug && !meta?.data?.dropBySlug)
      return NextResponse.json({ error: "Collection or drop not found. Check the link." }, { status: 404 });
    const elig = await gql(slug, "DropEligibilityQuery", ELIGIBILITY_QUERY, {
      collectionSlug: slug, address,
    });
    const result = buildResult(slug, address, meta, elig, false);
    if (!result) return NextResponse.json({ error: "Collection or drop not found. Check the link." }, { status: 404 });
    return NextResponse.json(result);
  } catch (e: any) {
    if (e?.status === 429)
      return NextResponse.json({ error: "OpenSea is busy, wait a minute and try again" }, { status: 429 });
    return NextResponse.json({ error: "Check failed, please try again" }, { status: 502 });
  }
}
