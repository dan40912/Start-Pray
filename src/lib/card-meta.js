const GALLERY_PREFIX = "gallery::";

function normalizeString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function pushEntry(value, info, gallery) {
  const entry = normalizeString(value);
  if (!entry) return;
  if (entry.startsWith(GALLERY_PREFIX)) {
    const url = entry.slice(GALLERY_PREFIX.length).trim();
    if (url) gallery.push(url);
    return;
  }
  info.push(entry);
}

export function parseCardMeta(meta) {
  const info = [];
  const gallery = [];

  if (!meta) {
    return { info, gallery };
  }

  if (Array.isArray(meta)) {
    meta.forEach((item) => pushEntry(item, info, gallery));
    return { info, gallery };
  }

  if (typeof meta === "object") {
    if (Array.isArray(meta.info)) {
      meta.info.forEach((item) => pushEntry(item, info, gallery));
    }
    if (Array.isArray(meta.gallery)) {
      meta.gallery.forEach((url) => {
        const normalized = normalizeString(url);
        if (normalized) gallery.push(normalized);
      });
    }
    if (Array.isArray(meta.entries)) {
      meta.entries.forEach((item) => pushEntry(item, info, gallery));
    }
    return { info, gallery };
  }

  if (typeof meta === "string") {
    pushEntry(meta, info, gallery);
  }

  return { info, gallery };
}

export function isInternalUploadUrl(value) {
  return typeof value === "string" && value.startsWith("/uploads/");
}

export function resolveSingleCardImage(card) {
  return parseCardMeta(card.meta).gallery.find((url) => isInternalUploadUrl(url) && url.length <= 191) || card.image;
}

export function withoutCardGallery(card) {
  return { ...card, image: resolveSingleCardImage(card), meta: parseCardMeta(card.meta).info };
}

export { GALLERY_PREFIX };
