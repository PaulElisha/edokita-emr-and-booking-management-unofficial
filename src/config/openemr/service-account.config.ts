/** @format */

// The service account is used for provisioning, system lookups, and
// patient-facing routes where OpenEMR patient-context writes are unsupported.
export const SERVICE_ACCOUNT_GRANT = "password" as const;

export const SERVICE_ACCOUNT_USER_ROLE = "users" as const;

export const SERVICE_ACCOUNT_SCOPE = [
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
].join(" ");
