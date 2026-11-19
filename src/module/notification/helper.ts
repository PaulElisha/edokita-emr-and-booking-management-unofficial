/** @format */

import { db } from "@db/db.ts";
import { notifications } from "@db/schema/messaging.ts";
import logger from "@app/logger.ts";
import { unique } from "@shared/util/array.ts";

export interface NotifyInput {
 type: string;
 title: string;
 body?: string;
 data?: Record<string, unknown>;
}

export async function notify(
 userId: string | null | undefined,
 input: NotifyInput,
): Promise<void> {
 if (!userId) return;
 try {
  await db.insert(notifications).values({
   userId,
   type: input.type,
   title: input.title,
   body: input.body,
   data: input.data,
  });
 } catch (e) {
  logger.warn(
   { err: e, userId, type: input.type },
   "Failed to create notification",
  );
 }
}

export async function notifyMany(
 userIds: Array<string | null | undefined>,
 input: NotifyInput,
): Promise<void> {
 const recipients = unique(userIds);
 if (recipients.length === 0) return;
 try {
  await db.insert(notifications).values(
   recipients.map((userId) => ({
    userId,
    type: input.type,
    title: input.title,
    body: input.body,
    data: input.data,
   })),
  );
 } catch (e) {
  logger.warn(
   { err: e, count: recipients.length, type: input.type },
   "Failed to create notifications",
  );
 }
}
