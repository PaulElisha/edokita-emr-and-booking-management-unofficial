/** @format */

// Preferred: the private_key_jwt client_credentials grant (system/* scopes).
// OpenEMR only exposes read-only system scopes (no system/*.write) and the
// Standard API rejects system-role tokens, so this grant is for FHIR reads.
// Writes and /api/* routes still require a user-scoped token from the legacy
// password grant until the oidc-broker token-exchange endpoint mints one.
export const SERVICE_ACCOUNT_GRANT = "client_credentials" as const;

export const CLIENT_ASSERTION_TYPE =
 "urn:ietf:params:oauth:client-assertion-type:jwt-bearer" as const;

export const SERVICE_ACCOUNT_SCOPE = [
 "api:fhir",
 "api:oemr",
 "system/Patient.read",
 "system/Observation.read",
 "system/Condition.read",
 "system/MedicationRequest.read",
 "system/AllergyIntolerance.read",
 "system/Immunization.read",
 "system/Procedure.read",
 "system/Encounter.read",
 "system/Practitioner.read",
 "system/Appointment.read",
 "system/ValueSet.read",
].join(" ");

export const SERVICE_ACCOUNT_PASSWORD_SCOPE = [
 "openid",
 "api:fhir",
 "api:oemr",
 "user/Patient.read",
 "user/Patient.write",
 "user/Observation.read",
 "user/Condition.read",
 "user/MedicationRequest.read",
 "user/AllergyIntolerance.read",
 "user/Immunization.read",
 "user/Procedure.read",
 "user/Encounter.read",
 "user/Practitioner.read",
 "user/Practitioner.write",
 "user/Appointment.read",
 "user/ValueSet.read",
 "user/user.rs",
 "user/facility.crus",
 "user/appointment.cruds",
 "user/encounter.crus",
 "user/vital.crus",
 "user/list.r",
 "user/medical_problem.cruds",
 "user/allergy.cruds",
 "user/medication.cruds",
 "user/prescription.crds",
 "user/soap_note.crus",
 "user/lab_order.crus",
 "user/lab_result.crus",
 "user/observation.cruds",
 "user/provision-staff.c",
 "user/token-exchange.c",
].join(" ");
