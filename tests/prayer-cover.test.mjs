import assert from "node:assert/strict";
import test from "node:test";
import { resolveSingleCardImage, withoutCardGallery } from "../src/lib/card-meta.js";
import { trackDetachedCardPhotos } from "../src/lib/card-cover-storage.mjs";

test("legacy prayer cards show the first valid album photo and keep other info", () => {
  const card = {
    image: "/uploads/selected-later.webp",
    meta: {
      info: ["備註"],
      gallery: ["https://example.com/invalid.webp", "/uploads/first.webp"],
      entries: ["補充", "gallery::/uploads/selected-later.webp"],
    },
  };

  assert.deepEqual(withoutCardGallery(card), {
    image: "/uploads/first.webp",
    meta: ["備註", "補充"],
  });
  assert.equal(resolveSingleCardImage({ image: "/img/logo.png", meta: [] }), "/img/logo.png");
});

test("detached legacy photos are tracked without changing existing upload ownership", async () => {
  const card = {
    ownerId: "customer-1",
    image: "/uploads/second.webp",
    meta: ["gallery::/uploads/first.webp", "gallery::/uploads/second.webp", "gallery::/uploads/third.webp"],
  };
  let saved;
  const database = { mediaUpload: { createMany: async (options) => { saved = options; } } };
  await trackDetachedCardPhotos(database, card, resolveSingleCardImage(card));
  assert.deepEqual(saved, {
    data: [
      { url: "/uploads/second.webp", ownerId: "customer-1" },
      { url: "/uploads/third.webp", ownerId: "customer-1" },
    ],
    skipDuplicates: true,
  });
});
