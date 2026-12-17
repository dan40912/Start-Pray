export const DEFAULT_THUMBNAIL_ROUTE = "/api/card-thumbnail";

export function buildDefaultThumbnailUrl(title) {
  const normalizedTitle = typeof title === "string" && title.trim() ? title.trim() : "代禱";
  let url = `${DEFAULT_THUMBNAIL_ROUTE}?title=`;
  for (const character of normalizedTitle) {
    const code = character.codePointAt(0);
    const encoded = encodeURIComponent(code >= 0xd800 && code <= 0xdfff ? "�" : character);
    // HomePrayerCard.image is VARCHAR(191). Keep complete URI-encoded characters.
    if (url.length + encoded.length > 191) break;
    url += encoded;
  }
  return url;
}

export function isDefaultThumbnailUrl(value) {
  return typeof value === "string" && value.startsWith(DEFAULT_THUMBNAIL_ROUTE);
}
