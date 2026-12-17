ALTER TABLE `prayerresponse` MODIFY `message` TEXT NOT NULL;

CREATE TABLE `mcp_write` (
    `ownerId` VARCHAR(191) NOT NULL,
    `operation` VARCHAR(24) NOT NULL,
    `requestId` CHAR(36) NOT NULL,
    `payloadHash` CHAR(64) NOT NULL,
    `result` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`ownerId`, `operation`, `requestId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
