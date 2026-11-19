/** @format */

import * as APIError from "@error/APIError.ts";
import logger from "@app/logger.ts";
import { Transactional } from "@db/transaction.ts";
import OpenEMRProvisionService from "@module/openemr/provision.service.ts";
import {
 findUserByEmail,
 findUserById,
 findUserByIdWithPassword,
} from "@module/user/helper.ts";
import { roleSchema } from "@db/schema/role.ts";
import { genderSchema } from "@shared/schemas/common.ts";
import { hashPassword, verifyPassword } from "@shared/util/password.ts";
import asError from "@shared/error/as-error.ts";
import { isProd } from "@/env.ts";
import type { Result } from "@shared/types.ts";
import {
 autoConnectOpenEMR,
 createRegisteredUser,
 isIdle,
 issuePasswordResetToken,
 issueSession,
 persistPasswordChange,
 persistPasswordReset,
 revokeSession,
 revokeUserRefreshTokens,
 rotateSession,
 verifyRefreshToken,
 type AuthResult,
} from "@module/auth/helper.ts";
import { z } from "zod";

export const registerSchema = z
 .object({
  email: z.string().email(),
  password: z.string().min(8),
  role: roleSchema,
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  clinicId: z.string().optional(),
  phone: z.string().min(1),
  birthDate: z.string().min(1),
  gender: genderSchema,
  npi: z.string().min(1).optional(),
 })
 .superRefine((value, ctx) => {
  if (value.role === "doctor" && !value.npi) {
   ctx.addIssue({
    code: "custom",
    message: "npi is required for doctors",
    path: ["npi"],
   });
  }
 });
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
 email: z.string().email(),
 password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshTokenSchema = z.object({
 refreshToken: z.string().min(1),
});
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;

export const changePasswordSchema = z.object({
 currentPassword: z.string().min(1),
 newPassword: z.string().min(8),
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const forgotPasswordSchema = z.object({
 email: z.string().email(),
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
 token: z.string().min(1),
 newPassword: z.string().min(8),
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

interface RefreshResult {
 token: string;
 refreshToken: string;
}

interface ForgotPasswordResult {
 success: true;
 resetToken?: string;
}

interface LogoutResult {
 success: true;
}

class AuthService {
 @Transactional()
 async register(input: RegisterInput): Promise<Result<AuthResult>> {
  try {
   const [existing] = await findUserByEmail(input.email);
   if (existing) {
    return [null, APIError.conflict("A user with this email already exists")];
   }
   const [provisioned, ex] = await OpenEMRProvisionService.provisionUser(
    input,
   );
   if (ex || !provisioned) {
    return [null, ex];
   }
   const [passwordHash, er] = await hashPassword(input.password);
   if (er || !passwordHash) {
    return [null, er];
   }
   const auth = await createRegisteredUser(
    input,
    provisioned.link,
    passwordHash,
   );
   await autoConnectOpenEMR(auth.user);
   return [auth, null];
  } catch (e) {
   return [null, asError(e)];
  }
 }

 @Transactional()
 async login(input: LoginInput): Promise<Result<AuthResult>> {
  try {
   const [user] = await findUserByEmail(input.email);
   if (!user) return [null, APIError.unauthorized("Invalid email or password")];
   const [valid, err] = await verifyPassword({
    password: input.password,
    hash: user.passwordHash,
   });
   if (err) return [null, err];
   if (!valid) {
    return [null, APIError.unauthorized("Invalid email or password")];
   }
   await autoConnectOpenEMR(user);
   const [auth, authErr] = await issueSession(user);
   if (authErr || !auth) return [null, authErr];
   return [auth, null];
  } catch (e) {
   return [null, asError(e)];
  }
 }

 @Transactional()
 async refresh(
  input: RefreshTokenInput,
 ): Promise<Result<RefreshResult>> {
  try {
   const [verified, err] = await verifyRefreshToken(input.refreshToken);
   if (err || !verified) return [null, err];
   const { userId, createdAt } = verified;
   if (isIdle(createdAt)) {
    await revokeUserRefreshTokens(userId);
    return [
     null,
     APIError.unauthorized(
      "Session expired due to inactivity. Please log in again.",
     ),
    ];
   }
   const [user, findErr] = await findUserById(userId);
   if (!user) return [null, findErr];
   const issued = await rotateSession(user);
   return [{ token: issued.token, refreshToken: issued.refreshToken }, null];
  } catch (e) {
   return [null, asError(e)];
  }
 }

 @Transactional()
 async changePassword(
  userId: string,
  input: ChangePasswordInput,
 ): Promise<Result<{ success: true }>> {
  try {
   const [user, err] = await findUserByIdWithPassword(userId);
   if (err || !user) return [null, err];
   const [valid] = await verifyPassword({
    password: input.currentPassword,
    hash: user.passwordHash,
   });
   if (!valid) {
    return [null, APIError.badRequest("Current password is incorrect")];
   }
   const [hash, herr] = await hashPassword(input.newPassword);
   if (herr || !hash) {
    return [null, herr];
   }
   await persistPasswordChange(userId, hash);
   return [{ success: true }, null];
  } catch (e) {
   return [null, asError(e)];
  }
 }

 @Transactional()
 async forgotPassword(
  input: ForgotPasswordInput,
 ): Promise<Result<ForgotPasswordResult>> {
  try {
   const [user] = await findUserByEmail(input.email);
   if (!user) return [{ success: true }, null];
   const [token, err] = await issuePasswordResetToken(user.id);
   if (err || !token) return [null, err];
   logger.info({ userId: user.id }, "Password reset token issued");
   return [
    isProd() ? { success: true } : { success: true, resetToken: token },
    null,
   ];
  } catch (e) {
   return [null, asError(e)];
  }
 }

 @Transactional()
 async resetPassword(
  input: ResetPasswordInput,
 ): Promise<Result<{ success: true }>> {
  try {
   const [hash, herr] = await hashPassword(input.newPassword);
   if (herr || !hash) {
    return [null, herr];
   }
   await persistPasswordReset(input.token, hash);
   return [{ success: true }, null];
  } catch (e) {
   return [null, asError(e)];
  }
 }

 @Transactional()
 async logout(userId: string): Promise<Result<LogoutResult>> {
  try {
   await revokeSession(userId);
   return [{ success: true }, null];
  } catch (e) {
   return [null, asError(e)];
  }
 }
}

export default new AuthService();
