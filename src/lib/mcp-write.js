import { createHash } from "node:crypto";
import prisma from "@/lib/prisma";

function conflict() {
  return Object.assign(new Error("This request ID was already used for different content."), {
    code: "MCP_WRITE_CONFLICT",
    status: 409,
  });
}

export function prepareMcpWrite({ ownerId, operation, requestId, input, cardId, project }) {
  const key = { ownerId, operation, requestId: requestId.toLowerCase() };
  const where = { ownerId_operation_requestId: key };
  const payloadHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");

  const read = async () => {
    const previous = await prisma.mcpWrite.findUnique({ where });
    if (!previous) return null;
    if (previous.payloadHash !== payloadHash) throw conflict();
    return previous.result;
  };

  const save = async (persist) => {
    try {
      const record = await prisma.$transaction(async (tx) => {
        await tx.mcpWrite.create({ data: { ...key, payloadHash, result: {} } });
        if (cardId) {
          // Lock the target until the response is saved so a concurrent
          // visibility change cannot race the public-card check.
          const [card] = await tx.$queryRaw`
            SELECT id FROM home_prayer_card
            WHERE id = ${cardId} AND isPrivate = FALSE AND isBlocked = FALSE AND needsReview = FALSE
            FOR UPDATE
          `;
          if (!card) {
            throw Object.assign(new Error("This prayer is no longer available for replies."), {
              code: "MCP_CARD_UNAVAILABLE",
              status: 404,
            });
          }
        }
        const saved = await persist(tx);
        await tx.mcpWrite.update({ where, data: { result: project(saved) } });
        return saved;
      });
      return { record, replayed: false };
    } catch (error) {
      if (error.code !== "P2002") throw error;
      const previous = await read();
      if (!previous) throw error;
      return { record: previous, replayed: true };
    }
  };

  return { read, save };
}
