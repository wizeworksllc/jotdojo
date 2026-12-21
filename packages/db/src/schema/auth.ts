/** Who is signed in: Better Auth's own tables, 1.7.30. ADR-139.
 *  No row-level security: these rows are read to find out who the actor is. */
import { boolean, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./identity";

const time = (name: string) => timestamp(name, { withTimezone: true });
const stamps = {
  createdAt: time("created_at").notNull().defaultNow(),
  updatedAt: time("updated_at").notNull().defaultNow(),
};

export const authUsers = pgTable("auth_users", {
  /** The same id as in `users`: a sign-in is always somebody's. */
  id: uuid("id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  googleSub: text("google_sub"),
  ...stamps,
});

const userRef = () =>
  uuid("user_id").notNull().references(() => authUsers.id, { onDelete: "cascade" });

export const authSessions = pgTable("auth_sessions", {
  id: text("id").primaryKey(),
  token: text("token").notNull().unique(),
  userId: userRef(),
  expiresAt: time("expires_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  ...stamps,
}, (t) => [index("auth_sessions_user_id_idx").on(t.userId)]);

export const authAccounts = pgTable("auth_accounts", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: userRef(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: time("access_token_expires_at"),
  refreshTokenExpiresAt: time("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  ...stamps,
}, (t) => [
  uniqueIndex("auth_accounts_provider_id_account_id_key").on(t.providerId, t.accountId),
  index("auth_accounts_user_id_idx").on(t.userId),
]);

export const authVerifications = pgTable("auth_verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: time("expires_at").notNull(),
  ...stamps,
}, (t) => [index("auth_verifications_identifier_idx").on(t.identifier)]);
