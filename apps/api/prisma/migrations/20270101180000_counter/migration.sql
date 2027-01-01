-- CreateTable
CREATE TABLE "Counter" (
    "id" TEXT NOT NULL,
    "hits" INTEGER NOT NULL,
    "resetAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Counter_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Counter_resetAt_idx" ON "Counter"("resetAt");
