import { PrismaClient } from "@prisma/client";
import { parseCardMeta, resolveSingleCardImage } from "../src/lib/card-meta.js";
import { trackDetachedCardPhotos } from "../src/lib/card-cover-storage.mjs";

const apply = process.argv.includes("--apply");
const database = new PrismaClient();
const batchSize = 200;

async function migrate() {
  let lastId = 0;
  let affected = 0;
  let updated = 0;

  while (true) {
    const cards = await database.homePrayerCard.findMany({
      where: { id: { gt: lastId } },
      orderBy: { id: "asc" },
      take: batchSize,
      select: { id: true, ownerId: true, image: true, meta: true, updatedAt: true },
    });
    if (!cards.length) break;
    lastId = cards.at(-1).id;

    for (const card of cards) {
      const { info, gallery } = parseCardMeta(card.meta);
      if (!gallery.length) continue;
      affected += 1;
      if (!apply) continue;

      const image = resolveSingleCardImage(card);
      const migrated = await database.$transaction(async (tx) => {
        const result = await tx.homePrayerCard.updateMany({
          where: { id: card.id, updatedAt: card.updatedAt },
          data: { image, meta: info },
        });
        if (result.count) await trackDetachedCardPhotos(tx, card, image);
        return result.count;
      });
      updated += migrated;
    }
  }

  console.log(apply ? { affected, updated } : { affected, mode: "dry run" });
  if (apply && updated !== affected) {
    console.error("Some cards changed during migration. Run the migration again to process those cards.");
    process.exitCode = 1;
  }
}

try {
  await migrate();
} finally {
  await database.$disconnect();
}
