ALTER TABLE "slack_messages" ADD COLUMN "footer" text;--> statement-breakpoint
ALTER TABLE "slack_messages" ADD COLUMN "dedupe_key" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "slack_muted" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "slack_messages" ADD CONSTRAINT "slack_messages_dedupe_key_unique" UNIQUE("dedupe_key");