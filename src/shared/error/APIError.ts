/** @format */
import ErrorCode from "../enum/error-code.ts";
import HttpStatus, { type HttpStatusCodeType } from "@enum/http.ts";
import AppError from "./app-error.ts";
import BadRequestException from "./bad-request.ts";
import InternalServerError from "./internal-server.ts";
import NotFoundException from "./not-found.ts";
import UnauthorizedExceptionError from "./unauthorized.ts";

export function notFound(message = "Resource not found") {
 return new NotFoundException(
  message,
  HttpStatus.NOT_FOUND,
  ErrorCode.RESOURCE_NOT_FOUND,
 );
}

export function badRequest(message: string) {
 return new BadRequestException(
  message,
  HttpStatus.BAD_REQUEST,
  ErrorCode.BAD_REQUEST,
 );
}

export function internalServer(message: string) {
 return new InternalServerError(
  message,
  HttpStatus.INTERNAL_SERVER_ERROR,
  ErrorCode.INTERNAL_SERVER_ERROR,
 );
}

export function unauthorized(message = "Unauthorized, Please sign in") {
 return new UnauthorizedExceptionError(
  message,
  HttpStatus.UNAUTHORIZED,
  ErrorCode.AUTH_UNAUTHORIZED_ACCESS,
 );
}

export function forbidden(message = "Forbidden") {
 return new UnauthorizedExceptionError(
  message,
  HttpStatus.FORBIDDEN,
  ErrorCode.ACCESS_UNAUTHORIZED,
 );
}

export function validation(message = "Validation failed") {
 return new BadRequestException(
  message,
  HttpStatus.UNPROCESSABLE_ENTITY,
  ErrorCode.VALIDATION_ERROR,
 );
}

export function conflict(message = "Resource already exists") {
 return new AppError(message, HttpStatus.CONFLICT, ErrorCode.RESOURCE_CONFLICT);
}

export function methodNotAllowed(message = "Method not allowed") {
 return new AppError(
  message,
  HttpStatus.METHOD_NOT_ALLOWED,
  ErrorCode.METHOD_NOT_ALLOWED,
 );
}

export function tooManyRequests(message = "Too many requests") {
 return new AppError(
  message,
  HttpStatus.TOO_MANY_REQUESTS,
  ErrorCode.TOO_MANY_REQUESTS,
 );
}

export function openEmr(
 message = "Upstream OpenEMR request failed",
 statusCode: HttpStatusCodeType = HttpStatus.BAD_GATEWAY,
 details?: unknown,
) {
 return new AppError(message, statusCode, ErrorCode.OPENEMR_API_ERROR, details);
}
