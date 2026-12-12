import { ADMIN_SLACK_IDS } from 'astro:env/server';
import type { User } from '../db';

const admins = new Set(
  ADMIN_SLACK_IDS.split(',').map((id) => id.trim()).filter(Boolean),
);

export function isAdmin(user: Pick<User, 'slackId'> | null | undefined): boolean {
  return Boolean(user?.slackId && admins.has(user.slackId));
}
