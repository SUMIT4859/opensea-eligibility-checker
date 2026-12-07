// OpenSea eligibility checker — server-side only.
// Queries are the working ones from the mint bot (minter/client.py).
// Spike result (2026-12-07, slug "the-pandons"): unauthenticated
// DropEligibilityQuery returns accountStageEligibility=null and
// stages.isEligible=null with "Access denied / JWT_NOT_PROVIDED".
// So signed/allowlist stages need SIWE sign-in as that wallet.
// Public stages + quantity minted work unauthenticated.

export const SITE_URL = "https://opensea.io";
export const GRAPHQL_URL = "https://gql.opensea.io/graphql";
export const SIWE_STATEMENT =
  "Click to sign in and accept the Platform Terms of Service " +
  "(https://opensea.io/tos) and Privacy Policy (https://opensea.io/privacy).";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

export function osHeaders(slug: string, extra: Record<string, string> = {}) {
  return {
    accept: "application/json",
    "content-type": "application/json",
    origin: SITE_URL,
    referer: `${SITE_URL}/collection/${slug}`,
    "x-app-id": "os2-web",
    "user-agent": UA,
    ...extra,
  };
}

export function parseSlug(input: string): string | null {
  const s = (input || "").trim();
  if (!s) return null;
  const m = s.match(/opensea\.io\/(?:collection|assets)\/([a-z0-9\-_]+)/i);
  if (m) return m[1].toLowerCase();
  if (/^[a-z0-9\-_]+$/i.test(s)) return s.toLowerCase();
  return null;
}

export function isAddress(a: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test((a || "").trim());
}

// OpenSea sometimes drops the connection; retry a few times.
export async function fetchRetry(
  url: string,
  init: RequestInit,
  tries = 3
): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { ...init, cache: "no-store" });
      if (r.status === 429 || r.status >= 500) {
        if (i < tries - 1) {
          await new Promise((res) => setTimeout(res, 600 * (i + 1)));
          continue;
        }
      }
      return r;
    } catch (e) {
      last = e;
      await new Promise((res) => setTimeout(res, 600 * (i + 1)));
    }
  }
  throw last instanceof Error ? last : new Error("network error");
}

export async function gql(
  slug: string,
  operationName: string,
  query: string,
  variables: Record<string, unknown>,
  extraHeaders: Record<string, string> = {}
): Promise<any> {
  const r = await fetchRetry(GRAPHQL_URL, {
    method: "POST",
    headers: osHeaders(slug, extraHeaders),
    body: JSON.stringify({ operationName, query, variables }),
  });
  if (r.status === 429) {
    const e: any = new Error("rate limited");
    e.status = 429;
    throw e;
  }
  if (!r.ok) {
    const e: any = new Error(`OpenSea HTTP ${r.status}`);
    e.status = 502;
    throw e;
  }
  return r.json();
}

export const COLLECTION_QUERY = `
query MintCollectionMetadata($slug: String!) {
  collectionBySlug(slug: $slug) {
    __typename
    ... on Collection {
      name slug address imageUrl
      chain { identifier networkId }
    }
  }
  dropBySlug(slug: $slug) {
    __typename
    disabledReason
    identifier { contractAddress chain { identifier } }
    ... on Erc721SeaDropV1 { maxSupply totalSupply }
    stages {
      __typename uuid label stageType stageIndex startTime endTime
      maxTotalMintableByWallet
      price { token { unit symbol contractAddress chain { identifier } } }
    }
  }
}`;

export const ELIGIBILITY_QUERY = `
query DropEligibilityQuery($collectionSlug: String!, $address: Address!) {
  dropBySlug(slug: $collectionSlug) {
    ... on Erc721SeaDropV1 { minterQuantityMinted(minter: $address) }
    accountStageEligibility {
      wallets {
        address quantityMinted
        stages {
          dropStageUuid isEligible maxTotalMintableByWallet
          price { token { unit symbol contractAddress chain { identifier } } }
        }
      }
    }
    stages {
      uuid stageType stageIndex isEligible eligibleMinterAddress
      maxTotalMintableByWallet eligibleMaxTotalMintableByWallet
      eligiblePrice { token { unit symbol contractAddress chain { identifier } } }
    }
  }
}`;

export interface StageResult {
  uuid: string;
  label: string;
  stageType: string;
  startTime: string;
  endTime: string;
  status: "Upcoming" | "Live" | "Ended";
  // true = eligible, false = not eligible, null = unknown (needs sign-in)
  isEligible: boolean | null;
  reason: string;
  maxPerWallet: number;
  quantityMinted: number;
  remaining: number | null;
  priceUnit: number;
  priceSymbol: string;
}

export function buildResult(
  slug: string,
  address: string,
  meta: any,
  elig: any,
  signedIn: boolean
) {
  const col = meta?.data?.collectionBySlug;
  const drop = meta?.data?.dropBySlug;
  if (!col && !drop) return null;
  const stagesMeta: any[] = drop?.stages || [];
  const eligDrop = elig?.data?.dropBySlug || {};
  const quantityMinted = Number(eligDrop.minterQuantityMinted || 0);
  const wallets: any[] =
    eligDrop.accountStageEligibility?.wallets || [];
  const myWallet = wallets.find(
    (w) => (w.address || "").toLowerCase() === address.toLowerCase()
  );
  const topStages: any[] = eligDrop.stages || [];
  const now = Date.now();

  const stages: StageResult[] = stagesMeta.map((st) => {
    const start = Date.parse(st.startTime);
    const end = Date.parse(st.endTime);
    const status: StageResult["status"] =
      now < start ? "Upcoming" : now < end ? "Live" : "Ended";
    const priceTok = st.price?.token || {};
    let priceUnit = Number(priceTok.unit || 0);
    let priceSymbol = priceTok.symbol || "ETH";
    let maxPerWallet = Number(st.maxTotalMintableByWallet || 1);
    let isEligible: boolean | null = null;
    let reason = "";
    let remaining: number | null = null;

    if (st.stageType === "PUBLIC_SALE") {
      remaining = Math.max(0, maxPerWallet - quantityMinted);
      isEligible = remaining > 0;
      reason = isEligible
        ? `Eligible (${remaining} Left)`
        : `Already minted maximum allocation (${quantityMinted}/${maxPerWallet})`;
    } else {
      const mine = myWallet?.stages?.find(
        (s: any) => s.dropStageUuid === st.uuid
      );
      const top = topStages.find((s: any) => s.uuid === st.uuid);
      const eligFlag =
        mine?.isEligible ?? (signedIn ? top?.isEligible : null);
      if (mine?.maxTotalMintableByWallet != null)
        maxPerWallet = Number(mine.maxTotalMintableByWallet);
      else if (top?.eligibleMaxTotalMintableByWallet != null)
        maxPerWallet = Number(top.eligibleMaxTotalMintableByWallet);
      const pTok = mine?.price?.token || top?.eligiblePrice?.token;
      if (pTok?.unit != null) {
        priceUnit = Number(pTok.unit);
        priceSymbol = pTok.symbol || priceSymbol;
      }
      if (eligFlag === true) {
        remaining = Math.max(0, maxPerWallet - quantityMinted);
        isEligible = remaining > 0;
        reason = isEligible
          ? `Eligible (${remaining} Left)`
          : `Already minted maximum allocation (${quantityMinted}/${maxPerWallet})`;
      } else if (eligFlag === false) {
        isEligible = false;
        remaining = 0;
        reason = "Not on Allowlist";
      } else {
        // Unknown — never call this "not eligible".
        isEligible = null;
        reason = signedIn
          ? "Check failed, please try again"
          : "Connect wallet and sign to check this stage";
      }
    }

    return {
      uuid: st.uuid,
      label: st.label || st.stageType,
      stageType: st.stageType,
      startTime: st.startTime,
      endTime: st.endTime,
      status,
      isEligible,
      reason,
      maxPerWallet,
      quantityMinted,
      remaining,
      priceUnit,
      priceSymbol,
    };
  });

  return {
    collection: {
      name: col?.name || slug,
      slug,
      imageUrl: col?.imageUrl || null,
      contractAddress:
        col?.address || drop?.identifier?.contractAddress || null,
      chain: col?.chain?.identifier || drop?.identifier?.chain?.identifier || null,
      chainId: col?.chain?.networkId ?? null,
      totalSupply: drop?.totalSupply ?? null,
      maxSupply: drop?.maxSupply ?? null,
    },
    address,
    signedIn,
    quantityMinted,
    stages,
  };
}
