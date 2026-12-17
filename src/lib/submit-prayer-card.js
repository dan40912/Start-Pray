import { NextResponse } from "next/server";
import { recordAnalyticsAction } from "@/lib/server-analytics";

import { isInternalUploadUrl, parseCardMeta } from "@/lib/card-meta";
import { MAX_CARD_DESCRIPTION_LENGTH, MAX_CARD_TITLE_LENGTH } from "@/lib/card-limits";
import { ensureActiveCustomer } from "@/lib/customer-access";
import { buildDefaultThumbnailUrl, isDefaultThumbnailUrl } from "@/lib/default-thumbnail";
import { createHomeCard } from "@/lib/homeCards";
import { toPublicPrayerCard } from "@/lib/anonymous-prayer-avatar";
import { readClientIp } from "@/lib/client-ip";
import {
  GUEST_RESPONSE_COOKIE,
  createGuestId,
  guestCookieOptions,
  hashDailyIp,
  hashGuestId,
} from "@/lib/guest-response";
import { sanitizePrayerLocationPayload } from "@/lib/prayerLocations";
import prisma from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rateLimit";
import { readSessionUser } from "@/lib/server-session";
import { isLowTrust } from "@/lib/trustScore";

const MAX_TITLE_LENGTH = MAX_CARD_TITLE_LENGTH;
const MAX_DESCRIPTION_LENGTH = MAX_CARD_DESCRIPTION_LENGTH;
const GUEST_CREATE_WINDOW_MS = 60 * 60 * 1000;
const GUEST_CREATE_LIMIT = 3;
const guestCreateAttempts = new Map();

function sanitizeCreatePayload(body) {
  if (!body || typeof body !== "object") {
    throw new Error("Invalid payload");
  }

  if (!body.title || typeof body.title !== "string") {
    throw new Error("Title is required");
  }

  if (!body.categoryId) {
    throw new Error("categoryId is required");
  }

  const title = body.title.trim().slice(0, MAX_TITLE_LENGTH);
  const description =
    typeof body.description === "string" ? body.description.trim().slice(0, MAX_DESCRIPTION_LENGTH) : "";

  if (!title) {
    throw new Error("Title is required");
  }

  if (!description) {
    throw new Error("Description is required");
  }

  const image = typeof body.image === "string" ? body.image.trim() : "";
  const coverImage = image || buildDefaultThumbnailUrl(title);
  if (!isInternalUploadUrl(coverImage) && !isDefaultThumbnailUrl(coverImage)) {
    throw new Error("Image must be uploaded from this site or use the default thumbnail");
  }

  const { info: normalizedMeta, gallery } = parseCardMeta(body.meta);
  if (gallery.length) throw new Error("每則代禱只能使用一張封面照片。");

  return {
    title,
    slug: body.slug?.trim(),
    image: coverImage,
    alt: body.alt?.trim(),
    description,
    tags: Array.isArray(body.tags) ? body.tags : [],
    meta: normalizedMeta,
    detailsHref: body.detailsHref?.trim(),
    voiceHref: body.voiceHref?.trim(),
    categoryId: Number(body.categoryId),
    isPrivate: Boolean(body.isPrivate),
    shareToThreads: body.shareToThreads === true,
    ...sanitizePrayerLocationPayload(body),
  };
}

function assertGuestCanCreate(request, body, payload) {
  if (typeof body?.website === "string" && body.website.trim()) {
    const error = new Error("目前無法建立這則代禱，請稍後再試。");
    error.status = 400;
    throw error;
  }

  if (body?.acceptedGuestTerms !== true) {
    const error = new Error("請先確認訪客送出提醒。");
    error.status = 422;
    throw error;
  }

  if (payload.voiceHref) {
    const error = new Error("請登入後再加入語音連結。");
    error.status = 401;
    throw error;
  }

  if (!isDefaultThumbnailUrl(payload.image)) {
    const error = new Error("請登入後再上傳圖片。");
    error.status = 401;
    throw error;
  }


  const key = readClientIp(request);
  const now = Date.now();
  const recentAttempts = (guestCreateAttempts.get(key) || []).filter(
    (timestamp) => now - timestamp < GUEST_CREATE_WINDOW_MS
  );
  if (recentAttempts.length >= GUEST_CREATE_LIMIT) {
    const error = new Error("短時間內送出的訪客代禱較多，請稍後再試。");
    error.status = 429;
    throw error;
  }
  recentAttempts.push(now);
  guestCreateAttempts.set(key, recentAttempts);
}

export async function submitPrayerCard(request, { member, save } = {}) {
  try {
    const session = member || readSessionUser();
    const user = session?.userId ? await ensureActiveCustomer(session) : null;
    const body = await request.json();
    const payload = sanitizeCreatePayload(body);
    if (payload.shareToThreads && payload.isPrivate) {
      return NextResponse.json(
        { message: "私密代禱不能提交至 Threads 審閱。" },
        { status: 422 }
      );
    }
    const category = await prisma.homePrayerCategory.findFirst({
      where: { id: payload.categoryId, isActive: true },
      select: { id: true },
    });
    if (!category) {
      return NextResponse.json({ message: "Please choose an active category." }, { status: 422 });
    }
    if (!user) {
      assertGuestCanCreate(request, body, payload);
    }

    // PRD-005:登入會員的頻率限制與信任分數判斷
    let needsReview = false;
    if (user?.id) {
      const profile = await prisma.user.findUnique({
        where: { id: user.id },
        select: { createdAt: true, flaggedCount: true, isBlocked: true },
      });
      const lowTrust = isLowTrust(profile || {});
      const limit = await checkRateLimit({
        userId: user.id,
        action: "createCard",
        multiplier: lowTrust ? 0.5 : 1,
      });
      if (!limit.allowed) {
        return NextResponse.json(
          { message: "短時間內建立的代禱較多，請稍後再試。" },
          { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
        );
      }
      needsReview = lowTrust;
    }

    // Anonymous submissions get the same fingerprint pair that anonymous
    // responses have always stored, so a moderator can tell one guest posting
    // five cards from five different guests. Members are identified by ownerId
    // and need no fingerprint.
    let guestId = null;
    let guestSessionHash = null;
    let ipHash = null;
    if (!user) {
      guestId = request.cookies.get(GUEST_RESPONSE_COOKIE)?.value || createGuestId();
      guestSessionHash = hashGuestId(guestId);
      ipHash = hashDailyIp(request);
    }

    const persist = async (tx) => {
      const card = await createHomeCard({
        ...payload,
        detailsHref: "",
        needsReview,
        ownerId: user?.id ?? null,
        guestSessionHash,
        ipHash,
      }, tx);
      if (payload.shareToThreads) {
        await tx.prayerThreadsShare.create({ data: { cardId: card.id } });
      }
      return toPublicPrayerCard(await tx.homePrayerCard.update({
        where: { id: card.id },
        data: { detailsHref: `/prayfor/${card.id}` },
        include: {
          category: true,
          owner: { select: { name: true, username: true, avatarUrl: true } },
          _count: { select: { responses: true } },
        },
      }));
    };
    const { record: created, replayed } = save
      ? await save(persist)
      : { record: await prisma.$transaction(persist), replayed: false };
    if (!replayed && !payload.isPrivate) await recordAnalyticsAction(request, "create");
    const result = NextResponse.json(created, { status: 201 });
    // Same cookie the response flow uses, so one guest keeps one identity
    // across both actions instead of minting a fresh one per submission.
    if (guestId) result.cookies.set(GUEST_RESPONSE_COOKIE, guestId, guestCookieOptions());
    return result;
  } catch (error) {
    if (error?.code === "UNAUTHENTICATED") {
      return NextResponse.json({ message: "Please sign in." }, { status: 401 });
    }
    if (error?.code === "ACCOUNT_BLOCKED") {
      return NextResponse.json({ message: "Your account is blocked." }, { status: 403 });
    }
    if (Number.isInteger(error?.status)) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }

    console.error("Create prayer card failed:", member ? error.code || error.name : error);
    // Prisma's own message ("Invalid `prisma.homePrayerCard.create()`
    // invocation: ...") is for the log, not for someone who just wrote out
    // their prayer.
    if (typeof error?.name === "string" && error.name.startsWith("PrismaClient")) {
      return NextResponse.json(
        { message: "代禱暫時沒有存成功，請稍後再試一次。你寫的內容還留在頁面上。" },
        { status: 500 }
      );
    }
    return NextResponse.json(
      { message: error.message || "Failed to create card" },
      { status: 400 }
    );
  }
}
