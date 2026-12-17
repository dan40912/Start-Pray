import { isInternalUploadUrl, parseCardMeta } from "./card-meta.js";

export async function trackDetachedCardPhotos(database, card, retainedImage) {
  const { gallery } = parseCardMeta(card.meta);
  const detached = [...new Set([card.image, ...gallery])].filter(
    (url) => isInternalUploadUrl(url) && url !== retainedImage && url.length <= 512
  );
  if (!detached.length) return;

  // No owner is represented by an empty ID, which cannot match a customer
  // session. Tracking these URLs prevents the legacy public-file fallback.
  await database.mediaUpload.createMany({
    data: detached.map((url) => ({ url, ownerId: card.ownerId ?? "" })),
    skipDuplicates: true,
  });
}
