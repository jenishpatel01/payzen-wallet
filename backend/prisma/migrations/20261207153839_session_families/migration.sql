-- AlterTable
ALTER TABLE "user_sessions" ADD COLUMN     "family_id" UUID,
ADD COLUMN     "rotated_from_id" UUID;

-- CreateIndex
CREATE INDEX "user_sessions_family_id_idx" ON "user_sessions"("family_id");
