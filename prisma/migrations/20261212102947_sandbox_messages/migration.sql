-- CreateTable
CREATE TABLE "sandbox_messages" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "messageId" INTEGER NOT NULL,
    "fromName" TEXT,
    "text" TEXT NOT NULL,
    "keyboard" JSONB,
    "photoUrl" TEXT,
    "photoData" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sandbox_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sandbox_messages_chatId_createdAt_idx" ON "sandbox_messages"("chatId", "createdAt");
