ALTER TABLE "submissions" ALTER COLUMN "demo_url" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN "cad" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "guide_feedback" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "github_username" text;