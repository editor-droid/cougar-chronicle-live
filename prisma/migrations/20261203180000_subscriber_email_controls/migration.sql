-- Staff can skip the subscriber list email for one story. Default on.
ALTER TABLE "Post" ADD COLUMN "emailSubscribers" BOOLEAN NOT NULL DEFAULT true;

-- Sports is its own list. People who already receive news keep sports.
ALTER TABLE "Subscriber" ADD COLUMN "wantsSports" BOOLEAN NOT NULL DEFAULT true;
UPDATE "Subscriber" SET "wantsSports" = "wantsNews";

-- Raised on unsubscribe so previously signed links stop verifying.
ALTER TABLE "Subscriber" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- One-time account links. Only a hash of the token is stored.
CREATE TABLE "LoginLink" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LoginLink_tokenHash_key" ON "LoginLink"("tokenHash");
CREATE INDEX "LoginLink_email_createdAt_idx" ON "LoginLink"("email", "createdAt");
