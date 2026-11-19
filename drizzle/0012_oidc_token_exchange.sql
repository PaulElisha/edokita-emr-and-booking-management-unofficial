ALTER TABLE "openemr_tokens" DROP COLUMN IF EXISTS "refresh_token";--> statement-breakpoint
ALTER TABLE "openemr_tokens" DROP COLUMN IF EXISTS "refresh_expires_at";--> statement-breakpoint
ALTER TABLE "openemr_tokens" DROP COLUMN IF EXISTS "subject";--> statement-breakpoint
ALTER TABLE "openemr_tokens" ADD COLUMN IF NOT EXISTS "site" text NOT NULL DEFAULT 'default';--> statement-breakpoint
DROP TABLE IF EXISTS "openemr_auth_states";--> statement-breakpoint
ALTER TABLE "app_users" DROP COLUMN IF EXISTS "openemr_username";--> statement-breakpoint
ALTER TABLE "app_users" DROP COLUMN IF EXISTS "openemr_password";
