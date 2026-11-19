/** @format */
import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./user.ts";

export const openemrTokens = pgTable("openemr_tokens", {
 userId: uuid("user_id")
  .primaryKey()
  .references(() => users.id, { onDelete: "cascade" }),
 accessToken: text("access_token").notNull(),
 expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
 scope: text("scope"),
 site: text("site").notNull().default("default"),
 updatedAt: timestamp("updated_at", { withTimezone: true })
  .notNull()
  .defaultNow(),
});
