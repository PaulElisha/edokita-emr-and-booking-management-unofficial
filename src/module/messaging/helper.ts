/** @format */

import { db } from "@db/db.ts";
import {
 conversationMessages,
 conversationThreads,
} from "@db/schema/messaging.ts";
import {
 findUserByPatientId,
 findUserByPractitionerId,
 type PublicUser,
} from "@module/user/helper.ts";
import { notifyMany } from "@module/notification/helper.ts";
import * as APIError from "@error/APIError.ts";
import type { Result } from "@shared/types.ts";
import asError from "@shared/error/as-error.ts";
import { unique } from "@shared/util/array.ts";
import { eq } from "drizzle-orm";

export type ThreadRow = typeof conversationThreads.$inferSelect;
export type MessageRow = typeof conversationMessages.$inferSelect;

function canAccess(thread: ThreadRow, user: PublicUser): boolean {
 if (user.role === "admin") return true;
 if (thread.createdBy === user.id) return true;
 if (user.openemr.patientId && thread.patientId === user.openemr.patientId)
  return true;
 if (
  user.openemr.practitionerId &&
  thread.practitionerId === user.openemr.practitionerId
 )
  return true;
 return false;
}

export async function loadThread(
 threadId: string,
 user: PublicUser,
): Promise<Result<ThreadRow>> {
 const [thread] = await db
  .select()
  .from(conversationThreads)
  .where(eq(conversationThreads.id, threadId))
  .limit(1);
 if (!thread) return [null, APIError.notFound("Conversation not found")];
 if (!canAccess(thread, user)) {
  return [null, APIError.notFound("Conversation not found")];
 }
 return [thread, null];
}

export async function persistMessage(
 threadId: string,
 senderId: string,
 body: string,
): Promise<MessageRow> {
 const [created] = await db
  .insert(conversationMessages)
  .values({ threadId, senderId, body })
  .returning();
 if (!created) throw asError("Failed to send message");
 await db
  .update(conversationThreads)
  .set({ lastMessageAt: new Date() })
  .where(eq(conversationThreads.id, threadId));
 return created;
}

export async function notifyRecipients(
 thread: ThreadRow,
 user: PublicUser,
): Promise<void> {
 const [patient, practitioner] = await Promise.all([
  thread.patientId ? findUserByPatientId(thread.patientId) : null,
  thread.practitionerId
   ? findUserByPractitionerId(thread.practitionerId)
   : null,
 ]);
 const recipients = unique([
  thread.createdBy,
  patient?.[0]?.id,
  practitioner?.[0]?.id,
 ]).filter((id) => id !== user.id);
 await notifyMany(recipients, {
  type: "message",
  title: "New message",
  body: thread.subject ?? "You have a new message",
  data: { threadId: thread.id },
 });
}
