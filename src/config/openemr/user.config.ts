/** @format */

// OpenEMR scopes requested per application role during the silent OIDC
// token-exchange flow. These mirror the role permissions enforced by the app.
// `offline_access` is intentionally omitted: tokens are re-exchanged by the
// backend whenever the short-lived access token expires.
export const ROLE_SCOPES: Record<string, string> = {
 patient:
  "api:fhir api:oemr patient/Patient.read patient/Observation.read patient/Condition.read patient/MedicationRequest.read patient/AllergyIntolerance.read patient/Immunization.read patient/Procedure.read patient/Encounter.read patient/Appointment.read patient/observation.rs",
 doctor:
  "api:fhir api:oemr user/Patient.read user/Patient.write user/Observation.read user/Condition.read user/MedicationRequest.read user/AllergyIntolerance.read user/Immunization.read user/Procedure.read user/Encounter.read user/Practitioner.read user/Appointment.read user/appointment.cruds user/encounter.crus user/vital.crus user/list.r user/medical_problem.cruds user/allergy.cruds user/medication.cruds user/prescription.crds user/soap_note.crus user/lab_order.crus user/lab_result.crus user/observation.cruds",
 admin:
  "api:fhir api:oemr user/Patient.read user/Patient.write user/Practitioner.read user/Practitioner.write user/Observation.read user/Condition.read user/MedicationRequest.read user/AllergyIntolerance.read user/Immunization.read user/Procedure.read user/Encounter.read user/Appointment.read user/user.rs user/facility.crus user/appointment.cruds user/encounter.crus user/vital.crus user/list.r user/medical_problem.cruds user/allergy.cruds user/medication.cruds user/prescription.crds user/soap_note.crus user/lab_order.crus user/lab_result.crus user/observation.cruds",
 lab: "api:fhir api:oemr user/Patient.read user/Observation.read user/Procedure.read user/lab_order.crus user/lab_result.crus user/observation.rs",
};

export function roleScope(role: string): string {
 return ROLE_SCOPES[role] ?? ROLE_SCOPES.doctor;
}
