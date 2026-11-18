/** @format */

import type { AuthUser } from "@shared/http.ts";
import type { OpenEMRClient } from "@e-dokita/openemr-client";

declare global {
 namespace Express {
  interface Request {
   user?: AuthUser;
   openemr?: OpenEMRClient;
  }
 }
}
