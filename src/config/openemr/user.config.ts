/** @format */

// Grants used by staff members who connect their own OpenEMR account.
export const USER_AUTHORIZATION_GRANT = "authorization_code" as const;
export const USER_REFRESH_GRANT = "refresh_token" as const;

// OpenEMR scopes granted per application role during the authorization
// code flow. These mirror the role permissions enforced by the app.
export const ROLE_SCOPES: Record<string, string> = {
 patient:
  "openid offline_access api:fhir api:oemr patient/Patient.read patient/Observation.read patient/Condition.read patient/MedicationRequest.read patient/AllergyIntolerance.read patient/Immunization.read patient/Procedure.read patient/Encounter.read patient/Appointment.read patient/observation.rs",
 doctor:
  "openid offline_access api:fhir api:oemr user/Patient.read user/Patient.write user/Observation.read user/Condition.read user/MedicationRequest.read user/AllergyIntolerance.read user/Immunization.read user/Procedure.read user/Encounter.read user/Practitioner.read user/Appointment.read user/appointment.cruds user/encounter.crus user/vital.crus user/list.r user/medical_problem.cruds user/allergy.cruds user/medication.cruds user/prescription.crds user/soap_note.crus user/lab_order.crus user/lab_result.crus user/observation.cruds",
 admin:
  "openid offline_access api:fhir api:oemr user/Patient.read user/Patient.write user/Practitioner.read user/Practitioner.write user/Observation.read user/Condition.read user/MedicationRequest.read user/AllergyIntolerance.read user/Immunization.read user/Procedure.read user/Encounter.read user/Appointment.read user/user.rs user/facility.crus user/appointment.cruds user/encounter.crus user/vital.crus user/list.r user/medical_problem.cruds user/allergy.cruds user/medication.cruds user/prescription.crds user/soap_note.crus user/lab_order.crus user/lab_result.crus user/observation.cruds",
 lab: "openid offline_access api:fhir api:oemr user/Patient.read user/Observation.read user/Procedure.read user/lab_order.crus user/lab_result.crus user/observation.rs",
};
