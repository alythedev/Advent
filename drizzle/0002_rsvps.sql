CREATE TABLE "rsvps" (
	"email" text PRIMARY KEY NOT NULL,
	"timezone" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
