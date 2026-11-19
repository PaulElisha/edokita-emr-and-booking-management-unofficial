/** @format */
import { isOpenEMRError } from "@e-dokita/openemr-client";
import AppError from "./app-error.ts";
import ErrorCode from "@enum/error-code.ts";
import HttpStatus, { type HttpStatusCodeType } from "@enum/http.ts";

export default function asError(value: unknown, context?: string): Error {
 if (isOpenEMRError(value)) {
  return new AppError(
   context ? `${context}: ${value.message}` : value.message,
   (value.status ?? HttpStatus.BAD_GATEWAY) as HttpStatusCodeType,
   ErrorCode.OPENEMR_API_ERROR,
   value.body,
   value,
  );
 }
 if (value instanceof AppError) {
  if (!context) return value;
  return new AppError(
   `${context}: ${value.message}`,
   value.statusCode,
   value.errorCode,
   value.details,
   value,
  );
 }
 const original = value instanceof Error ? value : undefined;
 const message =
  original?.message ??
  (typeof value === "string" ? value : `Unknown error (${typeof value})`);
 const error = new Error(context ? `${context}: ${message}` : message, {
  cause: value,
 });
 if (original?.stack) error.stack = original.stack;
 return error;
}
