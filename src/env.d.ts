/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** the signed-in user, set by src/middleware.ts (null when signed out) */
    user: import('./db/schema').User | null;
    isAdmin: boolean;
    /** on the Clubs Team list: /admin/clubs only */
    isClubsTeam: boolean;
  }
}
