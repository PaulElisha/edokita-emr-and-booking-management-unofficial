/** @format */

import { AsyncLocalStorage } from "node:async_hooks";
import * as APIError from "@error/APIError.ts";
import type { OpenEMRClient } from "@e-dokita/openemr-client";

export interface OpenEMRRequestContext {
 client: OpenEMRClient;
 site: string;
}

const storage = new AsyncLocalStorage<OpenEMRRequestContext>();

export function runWithOpenEMR<T>(
 ctx: OpenEMRRequestContext,
 fn: () => T,
): T {
 return storage.run(ctx, fn);
}

export function getOpenEMRContext(): OpenEMRRequestContext {
 const ctx = storage.getStore();
 if (!ctx) {
  throw APIError.internalServer(
   "OpenEMR context is not available in this request",
  );
 }
 return ctx;
}

export function getOpenEMRClient(): OpenEMRClient {
 return getOpenEMRContext().client;
}
