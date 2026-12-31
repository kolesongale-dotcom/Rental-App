-- D-087: the one Gmail account the app sends from. The Google refresh token is stored encrypted.
CREATE TABLE "GmailConnection" (
    "id" TEXT NOT NULL DEFAULT 'gmail',
    "companyId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "refreshTokenEnc" TEXT NOT NULL,
    "connectedById" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failedAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "GmailConnection_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "GmailConnection" ADD CONSTRAINT "GmailConnection_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One mailbox for the whole app (MAIL_DRIVER is app-wide too).
ALTER TABLE "GmailConnection" ADD CONSTRAINT "gmail_connection_single" CHECK ("id" = 'gmail');
