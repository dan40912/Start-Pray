import { NextResponse } from "next/server";
import fallbackCards from "@/data/homeCards.json";
import { readHomeCards } from "@/lib/homeCards";
import { submitPrayerCard } from "@/lib/submit-prayer-card";

function toLowerSafe(value) {
  return typeof value === "string" ? value.toLowerCase() : "";
}

function parseLimit(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return undefined;
  return Math.floor(numeric);
}

function filterFallbackCards(options = {}) {
  const { search, sort, limit, categoryId, categorySlug, skip } = options;

  const limitValue = parseLimit(limit);
  const query = toLowerSafe(search?.trim?.());
  const slugFilter = categorySlug?.trim?.().toLowerCase?.() || null;
  const categoryIdFilter = categoryId != null ? String(categoryId).trim() : null;

  let results = Array.isArray(fallbackCards) ? [...fallbackCards] : [];

  if (slugFilter) {
    results = results.filter((card) => toLowerSafe(card?.category?.slug) === slugFilter);
  }

  if (categoryIdFilter) {
    results = results.filter((card) => {
      const cardCategoryId = card?.categoryId ?? card?.category?.id;
      return cardCategoryId != null && String(cardCategoryId) === categoryIdFilter;
    });
  }

  if (query) {
    results = results.filter((card) => {
      const haystack = [
        card?.title,
        card?.description,
        Array.isArray(card?.meta) ? card.meta.join(" ") : "",
        Array.isArray(card?.tags) ? card.tags.join(" ") : "",
        card?.category?.name,
      ]
        .map(toLowerSafe)
        .join(" ");

      return haystack.includes(query);
    });
  }

  if (sort === "responses") {
    results.sort((a, b) => {
      const aCount = a?._count?.responses ?? a?.responsesCount ?? 0;
      const bCount = b?._count?.responses ?? b?.responsesCount ?? 0;
      return bCount - aCount;
    });
  } else if (sort === "needsPrayer") {
    results.sort((a, b) => {
      const aCount = a?._count?.responses ?? a?.responsesCount ?? 0;
      const bCount = b?._count?.responses ?? b?.responsesCount ?? 0;
      if (aCount !== bCount) return aCount - bCount;
      const aDate = a?.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bDate = b?.createdAt ? new Date(b.createdAt).getTime() : 0;
      return bDate - aDate;
    });
  } else if (sort === "recent" || sort === "created") {
    results.sort((a, b) => {
      const aDate = a?.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bDate = b?.createdAt ? new Date(b.createdAt).getTime() : 0;
      return bDate - aDate;
    });
  }

  const skipValue = Number(skip);
  const start = Number.isFinite(skipValue) && skipValue > 0 ? Math.floor(skipValue) : 0;
  if (start > 0) {
    results = results.slice(start);
  }

  if (limitValue) {
    results = results.slice(0, limitValue);
  }

  return results;
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode");

  const options = {};

  // PRD-004:對外只接受 latest / popular / needsPrayer,非白名單一律 fallback latest
  const SORT_ALIASES = {
    latest: "recent",
    recent: "recent",
    popular: "responses",
    responses: "responses",
    needsPrayer: "needsPrayer",
  };
  const rawSort = searchParams.get("sort");
  if (rawSort) options.sort = SORT_ALIASES[rawSort] || "recent";

  const limit = searchParams.get("limit");
  if (limit) options.limit = limit;

  const skip = searchParams.get("skip");
  if (skip) options.skip = Number(skip);

  const categorySlug = searchParams.get("category");
  if (categorySlug && categorySlug !== "popular" && categorySlug !== "all") {
    options.categorySlug = categorySlug;
  }

  const categoryId = searchParams.get("categoryId");
  if (categoryId) options.categoryId = categoryId;

  const search = searchParams.get("search") || searchParams.get("q");
  if (search) options.search = search;

  if (!options.sort && categorySlug === "popular") {
    options.sort = "responses";
  }
  if (mode === "one") {
    options.sort = "needsPrayer";
    options.limit = 1;
  }

  try {
    // PRD-004:附帶公開回應數與最後回應時間;回應數排除已封鎖回應
    const include = {
      category: true,
      owner: { select: { name: true, username: true, avatarUrl: true } },
      _count: { select: { responses: { where: { isBlocked: false, moderationStatus: "APPROVED" } } } },
      responses: {
        where: { isBlocked: false, moderationStatus: "APPROVED" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true },
      },
    };
    const cards = await readHomeCards({ ...options, include });
    const mapped = cards.map((card) => {
      const { responses, ...rest } = card;
      return {
        ...rest,
        responseCount: card._count?.responses ?? 0,
        lastRespondedAt: responses?.[0]?.createdAt ?? null,
      };
    });
    return NextResponse.json(mode === "one" ? mapped[0] || null : mapped, { status: 200 });
  } catch (error) {
    console.error("[GET /api/home-cards] database error", error);
    const fallback = filterFallbackCards(options);
    return NextResponse.json(mode === "one" ? fallback[0] || null : fallback, {
      status: 200,
      headers: { "x-fallback-data": "static-home-cards" },
    });
  }
}

export function POST(request) {
  return submitPrayerCard(request);
}
