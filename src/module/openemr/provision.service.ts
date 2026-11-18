/** @format */

import type { RegisterInput } from "@module/auth/auth.service.ts";
import PatientService from "@module/patient/patient.service.ts";
import type {
 OpenEMRCredentials,
 OpenEMRProvision,
} from "@module/user/helper.ts";
import { toError } from "@shared/error/error.ts";
import type { Result } from "@shared/types.ts";
import { serviceAccountClient as openemr } from "@module/openemr/client-factory.ts";
import { runWithOpenEMR } from "@openemr/context.ts";
import { createOpenEMRLogin } from "./admin-ui.ts";
import { resolveAccountByEmail } from "./directory.ts";
import { generateOpenEMRPassword } from "./password.ts";

export interface OpenEMRProvisionResult {
 link: OpenEMRProvision;
 credentials?: OpenEMRCredentials;
}

export const provisionOpenEMRUser = async (
 input: RegisterInput,
): Promise<Result<OpenEMRProvisionResult>> => {
 try {
  if (input.role === "doctor" || input.role === "lab") {
   return await provisionClinicalStaff(input);
  }

  if (input.role === "patient") {
   return await provisionPatient(input);
  }

  if (input.role === "admin") {
   await provisionAdministrator(input);
  }

  return [{ link: {} }, null];
 } catch (e) {
  return [null, toError(e, "provisionOpenEMRUser")];
 }
};

async function provisionClinicalStaff(
 input: RegisterInput,
): Promise<Result<OpenEMRProvisionResult>> {
 const password = generateOpenEMRPassword();
 const [, createErr] = await createOpenEMRLogin({
  username: input.email,
  password,
  firstName: input.firstName,
  lastName: input.lastName,
  email: input.email,
  npi: input.npi,
  group: input.role === "doctor" ? "Physicians" : "Clinicians",
 });
 if (createErr) return [null, createErr];

 const [account, resolveErr] = await runWithOpenEMR(openemr, () =>
  resolveAccountByEmail(input.email),
 );
 if (resolveErr || !account) return [null, resolveErr];

 return [
  {
   link: { practitionerId: account.uuid },
   credentials: { username: input.email, password },
  },
  null,
 ];
}

async function provisionPatient(
 input: RegisterInput,
): Promise<Result<OpenEMRProvisionResult>> {
 const [created, err] = await runWithOpenEMR(openemr, () =>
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
async function provisionAdministrator(input: RegisterInput): Promise<void> {
 try {
  await createOpenEMRLogin({
   username: input.email,
   password: input.password,
   firstName: input.firstName,
   lastName: input.lastName,
   email: input.email,
   group: "Administrators",
  });
 } catch {
  // Intentionally ignored.
 }
}
