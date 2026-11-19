/** @format */

import { OpenEMR } from "@/env.ts";
import type { RegisterInput } from "@module/auth/auth.service.ts";
import PatientService from "@module/patient/patient.service.ts";
import type { OpenEMRProvision } from "@module/user/helper.ts";
import { createOpenEMRClient } from "@module/openemr/client-factory.ts";
import { runWithOpenEMR } from "@openemr/context.ts";
import * as APIError from "@shared/error/APIError.ts";
import asError from "@shared/error/as-error.ts";
import type { Result } from "@shared/types.ts";

export interface OpenEMRProvisionResult {
 link: OpenEMRProvision;
}

interface ProvisionStaffResponse {
 openemr_user_uuid?: string;
 uuid?: string;
}

class OpenEMRProvisionService {
 async provisionUser(
  input: RegisterInput,
 ): Promise<Result<OpenEMRProvisionResult>> {
  try {
   const site = input.clinicId || OpenEMR.defaultSite;

   if (input.role === "doctor" || input.role === "lab") {
    const uuid = await provisionStaff(input, site, input.role);
    return [{ link: { practitionerId: uuid } }, null];
   }

   if (input.role === "patient") {
    return await provisionPatient(input, site);
   }

   if (input.role === "admin") {
    return [{ link: await provisionAdministrator(input, site) }, null];
   }

   return [{ link: {} }, null];
  } catch (e) {
   return [null, asError(e, "provisionOpenEMRUser")];
  }
 }
}

async function provisionStaff(
 input: RegisterInput,
 site: string,
 role: "doctor" | "lab" | "admin",
): Promise<string> {
 const client = createOpenEMRClient({ kind: "service", site });
 const [created] = await client.standard.post<ProvisionStaffResponse>(
  "/api/oidc-broker/provision-staff",
  {
   email: input.email,
   firstName: input.firstName,
   lastName: input.lastName,
   npi: input.npi,
   role,
  },
 );
 const uuid = created?.openemr_user_uuid ?? created?.uuid;
 if (!uuid) {
  throw APIError.openEmr(
   "OpenEMR did not return the provisioned staff identifier",
  );
 }
 return uuid;
}

async function provisionPatient(
 input: RegisterInput,
 site: string,
): Promise<Result<OpenEMRProvisionResult>> {
 const client = createOpenEMRClient({ kind: "service", site });
 const [created, err] = await runWithOpenEMR({ client, site }, () =>
  PatientService.create({
   fname: input.firstName,
   lname: input.lastName,
   birthDate: input.birthDate,
   gender: input.gender,
   email: input.email,
   phone: input.phone,
  }),
 );
 if (err || !created) return [null, err];

 return [
  {
   link: {
    patientId: created.id ? String(created.id) : undefined,
    patientPid: created.pid,
   },
  },
  null,
 ];
}

// Admins can log into OpenEMR later; never block registration on this.
async function provisionAdministrator(
 input: RegisterInput,
 site: string,
): Promise<OpenEMRProvision> {
 try {
  const uuid = await provisionStaff(input, site, "admin");
  return { practitionerId: uuid };
 } catch {
  return {};
 }
}

export default new OpenEMRProvisionService();
