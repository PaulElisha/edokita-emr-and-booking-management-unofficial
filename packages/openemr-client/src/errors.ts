/** @format */

export interface OpenEMRErrorOptions {
 status?: number;
 code?: string;
 body?: unknown;
 cause?: unknown;
}

export class OpenEMRError extends Error {
 readonly status?: number;
 readonly code: string;
 readonly body?: unknown;

 constructor(message: string, options: OpenEMRErrorOptions = {}) {
  super(
   message,
   options.cause === undefined ? undefined : { cause: options.cause },
  );
  this.name = "OpenEMRError";
  this.status = options.status;
  this.code = options.code ?? "OPENEMR_API_ERROR";
  this.body = options.body;
 }
}

export function isOpenEMRError(value: unknown): value is OpenEMRError {
 return (
  value instanceof OpenEMRError ||
  (value instanceof Error && value.name === "OpenEMRError")
 );
}
