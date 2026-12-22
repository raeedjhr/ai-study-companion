-- CreateTable
CREATE TABLE "StudyTrick" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "documentId" TEXT NOT NULL,
    "acronymsJson" TEXT NOT NULL,
    "studyPlanJson" TEXT NOT NULL,
    "memoryHooksJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StudyTrick_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ExamAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "scopeMode" TEXT NOT NULL DEFAULT 'topic_focus',
    "slideStart" INTEGER,
    "slideEnd" INTEGER,
    "documentIdsJson" TEXT NOT NULL,
    "focusTopicId" TEXT,
    "questionCount" INTEGER NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "remainingSeconds" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "scorePercent" REAL,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "currentDifficulty" TEXT NOT NULL DEFAULT 'medium',
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME
);
INSERT INTO "new_ExamAttempt" ("completedAt", "correctCount", "currentDifficulty", "documentIdsJson", "durationSeconds", "focusTopicId", "id", "mode", "questionCount", "remainingSeconds", "scorePercent", "startedAt", "status", "title") SELECT "completedAt", "correctCount", "currentDifficulty", "documentIdsJson", "durationSeconds", "focusTopicId", "id", "mode", "questionCount", "remainingSeconds", "scorePercent", "startedAt", "status", "title" FROM "ExamAttempt";
DROP TABLE "ExamAttempt";
ALTER TABLE "new_ExamAttempt" RENAME TO "ExamAttempt";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "StudyTrick_documentId_key" ON "StudyTrick"("documentId");
