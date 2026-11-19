/** @format */
import { db } from "@db/db.ts";
import { notifications } from "@db/schema/messaging.ts";
import * as APIError from "@error/APIError.ts";
import { Transactional } from "@db/transaction.ts";
import { countParam } from "@shared/schemas/common.ts";
import type { ListResult, Result } from "@shared/types.ts";
import asError from "@shared/error/as-error.ts";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

type NotificationRow = typeof notifications.$inferSelect;

export const notificationQuerySchema = z.object({
 unread: z.enum(["true", "false"]).optional(),
 _count: countParam.default(50),
});
export type NotificationQuery = z.infer<typeof notificationQuerySchema>;

class NotificationService {
 list = async (
 userId: string,
 query: NotificationQuery,
 ): Promise<Result<ListResult<NotificationRow>>> => {
  try {
   const where =
    query.unread === "true"
     ? and(eq(notifications.userId, userId), isNull(notifications.readAt))
     : eq(notifications.userId, userId);
   const rows = await db
    .select()
    .from(notifications)
    .where(where)
    .orderBy(desc(notifications.createdAt))
    .limit(query._count);
   return [{ total: rows.length, items: rows }, null];
  } catch (e) {
   return [null, asError(e)];
  }
 };

 @Transactional()
 async markRead(
  userId: string,
  id: string,
 ): Promise<Result<{ success: true }>> {
  try {
   const [row] = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
    .returning({ id: notifications.id });
   if (!row) return [null, APIError.notFound("Notification not found")];
   return [{ success: true }, null];
  } catch (e) {
   return [null, asError(e)];
  }
 }

 @Transactional()
 async markAllRead(userId: string): Promise<Result<{ success: true }>> {
  try {
   await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
   return [{ success: true }, null];
  } catch (e) {
   return [null, asError(e)];
  }
 }
}

export default new NotificationService();
