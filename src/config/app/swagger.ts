/** @format */
import { Env } from "@/env.ts";
import { z, type ZodObject, type ZodType } from "zod";
import { registerSchema, loginSchema } from "@module/auth/auth.service.ts";
import {
 changePasswordSchema,
 forgotPasswordSchema,
 refreshTokenSchema,
 resetPasswordSchema,
} from "@module/auth/auth.service.ts";
import {
 doctorBodySchema,
 doctorListQuerySchema,
} from "@module/doctor/doctor.service.ts";
import {
 patientBodySchema,
 patientListQuerySchema,
} from "@module/patient/patient.service.ts";
import {
 appointmentBodySchema,
 appointmentListQuerySchema,
 appointmentRescheduleSchema,
 appointmentUpdateSchema,
 slotsQuerySchema,
} from "@module/appointment/appointment.service.ts";
import {
 allergyBodySchema,
 conditionBodySchema,
 emrClinicalItemParamSchema,
 emrClinicalParamSchema,
 emrEncounterParamSchema,
 emrObservationParamSchema,
 emrPatientParamSchema,
 emrSoapNoteParamSchema,
 emrVitalItemParamSchema,
 encounterBodySchema,
 medicationBodySchema,
 observationBodySchema,
 observationUpdateSchema,
 soapNoteBodySchema,
 vitalsBodySchema,
} from "@module/emr/emr.service.ts";
import {
 emrAccessPatientParamSchema,
 emrAccessRequestParamSchema,
 emrAccessRequestSchema,
 emrAccessReviewSchema,
} from "@module/emr-access/emr-access.service.ts";
import {
 prescriptionBodySchema,
 prescriptionListQuerySchema,
} from "@module/prescription/prescription.service.ts";
import {
 practitionerParamSchema,
 scheduleBodySchema,
} from "@module/schedule/schedule.service.ts";
import {
 waitlistBodySchema,
 waitlistQuerySchema,
} from "@module/waitlist/waitlist.service.ts";
import {
 messageBodySchema,
 threadBodySchema,
 threadListQuerySchema,
} from "@module/messaging/messaging.service.ts";
import { notificationQuerySchema } from "@module/notification/notification.service.ts";
import {
 labOrderBodySchema,
 labOrderListQuerySchema,
 labResultBodySchema,
 labResultListQuerySchema,
 labResultParamSchema,
} from "@module/lab/lab.service.ts";
import { updateUserSchema } from "@module/user/helper.ts";
import { idParamSchema } from "@shared/schemas/params.ts";

type JsonSchema = Record<string, unknown>;

const toJson = (schema: ZodType): JsonSchema =>
 z.toJSONSchema(schema, { target: "openapi-3.0" }) as JsonSchema;

const requestBody = (schema: ZodType) => ({
 content: { "application/json": { schema: toJson(schema) } },
});

const schemaRef = (name: string): JsonSchema => ({
 $ref: `#/components/schemas/${name}`,
});

const envelope = (data: JsonSchema): JsonSchema => ({
 type: "object",
 properties: { success: { type: "boolean" }, data },
});

const jsonResponse = (description: string, schemaName: string) => ({
 description,
 content: { "application/json": { schema: envelope(schemaRef(schemaName)) } },
});

const jsonArrayResponse = (description: string, itemName: string) => ({
 description,
 content: {
  "application/json": {
   schema: envelope({ type: "array", items: schemaRef(itemName) }),
  },
 },
});

const dataResponse = (description = "OK") => ({
 description,
 content: {
  "application/json": {
   schema: envelope({ type: "object", additionalProperties: true }),
  },
 },
});

const dataArrayResponse = (description = "OK") => ({
 description,
 content: {
  "application/json": {
   schema: envelope({
    type: "array",
    items: { type: "object", additionalProperties: true },
   }),
  },
 },
});

const ackResponse = (description = "OK") => ({
 description,
 content: {
  "application/json": {
   schema: { type: "object", properties: { success: { type: "boolean" } } },
  },
 },
});

const errorResponse = (description: string) => ({
 description,
 content: { "application/json": { schema: schemaRef("Error") } },
});

const errors = {
 "401": errorResponse("Missing or invalid bearer token"),
 "403": errorResponse("Caller role is not permitted to perform this action"),
 "422": errorResponse("Request validation failed"),
 "500": errorResponse("Unexpected server error"),
};

const publicErrors = {
 "422": errors["422"],
 "500": errors["500"],
};

const backedErrors = {
 ...errors,
 "502": errorResponse("Upstream OpenEMR error"),
};

interface Parameter {
 name: string;
 in: "path" | "query";
 required: boolean;
 schema: JsonSchema;
 description?: string;
}

const paramsFrom = (
 schema: ZodObject,
 location: Parameter["in"],
 forceRequired = false,
): Parameter[] => {
 const json = toJson(schema);
 const properties = (json.properties ?? {}) as Record<string, JsonSchema>;
 const required = new Set((json.required as string[] | undefined) ?? []);
 return Object.entries(properties).map(([name, prop]) => ({
  name,
  in: location,
  required: forceRequired || required.has(name),
  schema: prop,
 }));
};

const spec = {
 openapi: "3.0.0",
 info: {
  title: "E-Dokita EMR API",
  version: Env.VERSION,
  description:
   "A hospital management gateway built on top of the OpenEMR API (standard + FHIR R4). It exposes doctors, patients, appointments, admin metrics and patient EMR records.\n\n" +
   "**Authentication** — protected operations require a bearer JWT issued by `/api/auth/login` or `/api/auth/register`, supplied as `Authorization: Bearer <token>`. Obtain a new access token with `/api/auth/refresh`.\n\n" +
   "**Roles** — access is further restricted by the caller's role (`admin`, `doctor`, `lab`, `patient`); the role requirements are noted in each operation summary.\n\n" +
   "**Responses** — successful responses use the envelope `{ success: true, data }` unless otherwise noted. Errors use `{ success: false, error: { message, code, status, details } }`.",
 },
 servers: [{ url: Env.LOCAL_URL, description: "Current environment" }],
 tags: [
  { name: "System", description: "Health, version, capability and public keys" },
  { name: "Auth", description: "Registration, login, tokens and password flows" },
  { name: "Users", description: "Current user profile" },
  { name: "Admin", description: "Admin-only metrics, users and facilities" },
  { name: "Doctors", description: "Practitioner directory" },
  { name: "Patients", description: "Patient registry" },
  { name: "Appointments", description: "Booking and appointment lifecycle" },
  {
   name: "EMR Access",
   description: "Consent requests for time-limited patient record access",
  },
  {
   name: "EMR",
   description:
    "Clinical records: encounters, vitals, observations, conditions, allergies, medications and SOAP notes",
  },
  { name: "Prescriptions", description: "Medication prescriptions" },
  { name: "Schedules", description: "Provider working hours" },
  { name: "Waitlist", description: "Earlier-appointment requests" },
  { name: "Messaging", description: "Conversations and messages" },
  { name: "Notifications", description: "User notifications" },
  { name: "Lab", description: "Lab orders and results" },
 ],
 security: [{ bearerAuth: [] }],
 components: {
  securitySchemes: {
   bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
  },
  schemas: {
   Error: {
    type: "object",
    properties: {
     success: { type: "boolean", example: false },
     error: {
      type: "object",
      properties: {
       message: { type: "string" },
       code: { type: "string", example: "VALIDATION_ERROR" },
       status: { type: "integer", example: 422 },
       details: {
        description: "Additional error context (varies by error)",
        nullable: true,
       },
      },
      required: ["message", "code", "status"],
     },
    },
    required: ["success", "error"],
   },
   User: {
    type: "object",
    properties: {
     id: { type: "string" },
     email: { type: "string", format: "email" },
     role: {
      type: "string",
      enum: ["admin", "doctor", "lab", "patient"],
     },
     firstName: { type: "string" },
     lastName: { type: "string" },
     clinicId: { type: "string", nullable: true },
     sessionEpoch: { type: "integer" },
     openemr: {
      type: "object",
      properties: {
       subject: { type: "string", nullable: true },
       fhirUser: { type: "string", nullable: true },
       patientId: { type: "string", nullable: true },
       patientPid: { type: "string", nullable: true },
       practitionerId: { type: "string", nullable: true },
      },
     },
     createdAt: { type: "string", format: "date-time" },
    },
   },
   UserProfile: {
    type: "object",
    properties: {
     user: { $ref: "#/components/schemas/User" },
     openemr: {
      type: "object",
      properties: {
       connected: { type: "boolean" },
       expiresAt: { type: "string", format: "date-time", nullable: true },
       scope: { type: "string", nullable: true },
      },
     },
    },
   },
   AuthSession: {
    type: "object",
    description: "Authenticated session returned on register/login",
    properties: {
     user: schemaRef("User"),
     token: { type: "string", description: "App access JWT" },
     refreshToken: { type: "string", description: "Refresh token" },
    },
   },
   AuthTokens: {
    type: "object",
    description: "Rotated token pair returned on refresh",
    properties: {
     token: { type: "string" },
     refreshToken: { type: "string" },
    },
   },
   JsonWebKey: {
    type: "object",
    description:
     "A public JSON Web Key used to verify tokens signed by this service",
    properties: {
     kty: { type: "string", example: "RSA" },
     use: { type: "string", example: "sig" },
     alg: { type: "string", example: "RS256" },
     kid: { type: "string" },
     n: { type: "string", description: "RSA modulus (base64url)" },
     e: { type: "string", description: "RSA exponent (base64url)" },
    },
   },
   JsonWebKeySet: {
    type: "object",
    description: "The public keys (JWKS) for verifying this service's JWTs",
    properties: {
     keys: { type: "array", items: schemaRef("JsonWebKey") },
    },
   },
   PractitionerQualification: {
    type: "object",
    description:
     "Provider credential; OpenEMR exposes the specialty via users.specialty (Standard user API), not FHIR",
    properties: {
     npi: { type: "string" },
     specialty: { type: "string" },
    },
   },
   PractitionerAddress: {
    type: "object",
    properties: {
     line: { type: "string" },
     city: { type: "string" },
     state: { type: "string" },
     postalCode: { type: "string" },
     country: { type: "string" },
    },
   },
   Practitioner: {
    type: "object",
    properties: {
     id: { type: "string" },
     resourceType: { type: "string", example: "Practitioner" },
     given: { type: "string" },
     family: { type: "string" },
     fullName: { type: "string" },
     active: { type: "boolean" },
     title: { type: "string" },
     suffix: { type: "string" },
     email: { type: "string" },
     phone: { type: "string" },
     mobile: { type: "string" },
     homePhone: { type: "string" },
     fax: { type: "string" },
     address: schemaRef("PractitionerAddress"),
     qualifications: {
      type: "array",
      items: schemaRef("PractitionerQualification"),
     },
     npi: { type: "string" },
     specialty: { type: "string" },
     physicianType: { type: "string" },
     stateLicenseNumber: { type: "string" },
    },
   },
   PractitionerList: {
    type: "object",
    properties: {
     total: { type: "integer" },
     items: { type: "array", items: schemaRef("Practitioner") },
    },
   },
   Patient: {
    type: "object",
    properties: {
     id: { type: "string" },
     resourceType: { type: "string", example: "Patient" },
     given: { type: "string" },
     family: { type: "string" },
     fullName: { type: "string" },
     gender: { type: "string" },
     birthDate: { type: "string", format: "date" },
     ageYears: { type: "integer" },
     active: { type: "boolean" },
     phone: { type: "string" },
     email: { type: "string" },
     address: schemaRef("PractitionerAddress"),
    },
   },
   PatientList: {
    type: "object",
    properties: {
     total: { type: "integer" },
     items: { type: "array", items: schemaRef("Patient") },
    },
   },
   AppointmentParticipant: {
    type: "object",
    description: "A person, location or device on an appointment",
    properties: {
     role: { type: "string", example: "PPRF" },
     type: { type: "array", items: { type: "string" } },
     actorType: { type: "string", example: "Practitioner" },
     actorId: { type: "string" },
     actorDisplay: { type: "string" },
     status: { type: "string" },
    },
   },
   Appointment: {
    type: "object",
    properties: {
     id: { type: "string" },
     resourceType: { type: "string", example: "Appointment" },
     status: {
      type: "string",
      enum: [
       "proposed",
       "pending",
       "awaiting-payment",
       "booked",
       "rescheduled",
       "arrived",
       "fulfilled",
       "cancelled",
       "noshow",
       "entered-in-error",
       "checked-in",
       "waitlist",
      ],
     },
     start: { type: "string", format: "date-time" },
     end: { type: "string", format: "date-time" },
     type: { type: "string" },
     typeCode: { type: "string" },
     description: { type: "string" },
     participants: {
      type: "array",
      items: schemaRef("AppointmentParticipant"),
     },
     patientId: {
      type: "string",
      description: "Id of the patient participant on the appointment",
     },
     doctorId: {
      type: "string",
      description: "Id of the practitioner (primary performer)",
     },
     locationId: { type: "string" },
    },
   },
   AppointmentList: {
    type: "object",
    properties: {
     total: { type: "integer" },
     items: { type: "array", items: schemaRef("Appointment") },
    },
   },
   AppointmentCategory: {
    type: "object",
    properties: {
     code: { type: "string" },
     name: { type: "string" },
    },
   },
   Slot: {
    type: "object",
    properties: {
     start: { type: "string", format: "date-time" },
     end: { type: "string", format: "date-time" },
     available: { type: "boolean" },
    },
   },
   ObservationValue: {
    type: "object",
    properties: {
     value: {
      oneOf: [{ type: "number" }, { type: "string" }, { type: "boolean" }],
     },
     unit: { type: "string" },
    },
   },
   ObservationReferenceRange: {
    type: "object",
    properties: {
     low: { type: "number" },
     high: { type: "number" },
     unit: { type: "string" },
     text: { type: "string" },
    },
   },
   Observation: {
    type: "object",
    properties: {
     id: { type: "string" },
     code: { type: "string" },
     category: { type: "array", items: { type: "string" } },
     effective: { type: "string", format: "date-time" },
     value: schemaRef("ObservationValue"),
     referenceRange: {
      type: "array",
      items: schemaRef("ObservationReferenceRange"),
     },
     components: {
      type: "array",
      items: {
       type: "object",
       properties: {
        code: { type: "string" },
        value: schemaRef("ObservationValue"),
       },
      },
     },
     encounterId: { type: "string" },
     provider: {
      type: "object",
      properties: { id: { type: "string" }, name: { type: "string" } },
     },
     authoredAt: { type: "string", format: "date-time" },
    },
   },
   LabResult: {
    type: "object",
    additionalProperties: true,
    properties: {
     result_uuid: { type: "string" },
     procedure_result_id: { type: "integer" },
     result_code: { type: "string" },
     result_text: { type: "string" },
     result: { type: "string" },
     units: { type: "string" },
     range: { type: "string" },
     abnormal: { type: "string" },
     result_status: { type: "string" },
     date: { type: "string" },
     comments: { type: "string" },
     procedure_report_id: { type: "integer" },
     procedure_order_id: { type: "integer" },
     date_report: { type: "string" },
     report_status: { type: "string" },
     review_status: { type: "string" },
     patient_id: { type: "integer" },
    },
   },
  },
 },
 paths: {
  "/": {
   get: {
    tags: ["System"],
    summary: "Service index (name, status and docs link)",
    security: [],
    responses: { "200": dataResponse(), "500": errors["500"] },
   },
  },
  "/health": {
   get: {
    tags: ["System"],
    summary: "Liveness probe (status, uptime and timestamp)",
    security: [],
    responses: { "200": dataResponse(), "500": errors["500"] },
   },
  },
  "/.well-known/jwks.json": {
   get: {
    tags: ["System"],
    summary: "JSON Web Key Set (public keys for verifying this service's JWTs)",
    description:
     "Returns the public signing keys in JWK format. Verifiers fetch this to validate token signatures by matching the `kid` from the JWT header. Publicly cacheable for 1 hour.",
    security: [],
    responses: {
     "200": jsonResponse("OK", "JsonWebKeySet"),
     "500": errors["500"],
    },
   },
  },
  "/api/system/version": {
   get: {
    tags: ["System"],
    summary: "OpenEMR engine and version",
    security: [],
    responses: { "200": dataResponse(), ...publicErrors, "502": backedErrors["502"] },
   },
  },
  "/api/system/capability": {
   get: {
    tags: ["System"],
    summary: "Capability statement (supported FHIR resource types)",
    security: [],
    responses: { "200": dataResponse(), ...publicErrors, "502": backedErrors["502"] },
   },
  },
  "/api/auth/register": {
   post: {
    tags: ["Auth"],
    summary:
     "Sign up a patient, doctor or admin and provision the OpenEMR principal",
    description:
     "Creates an app user and issues a session. `npi` is required when `role` is `doctor`.",
    security: [],
    requestBody: requestBody(registerSchema),
    responses: {
     "201": jsonResponse("Created", "AuthSession"),
     "409": errorResponse("A user with this email already exists"),
     ...publicErrors,
     "502": backedErrors["502"],
    },
   },
  },
  "/api/auth/login": {
   post: {
    tags: ["Auth"],
    summary: "Log in with email and password; returns an app session JWT",
    security: [],
    requestBody: requestBody(loginSchema),
    responses: {
     "200": jsonResponse("OK", "AuthSession"),
     "401": errors["401"],
     ...publicErrors,
    },
   },
  },
  "/api/auth/refresh": {
   post: {
    tags: ["Auth"],
    summary: "Exchange a refresh token for a new access/refresh token pair",
    security: [],
    requestBody: requestBody(refreshTokenSchema),
    responses: {
     "200": jsonResponse("OK", "AuthTokens"),
     "401": errors["401"],
     ...publicErrors,
    },
   },
  },
  "/api/auth/forgot-password": {
   post: {
    tags: ["Auth"],
    summary:
     "Request a password reset token (returned only outside production)",
    security: [],
    requestBody: requestBody(forgotPasswordSchema),
    responses: { "200": dataResponse(), ...publicErrors },
   },
  },
  "/api/auth/reset-password": {
   post: {
    tags: ["Auth"],
    summary: "Set a new password using a reset token",
    security: [],
    requestBody: requestBody(resetPasswordSchema),
    responses: {
     "200": dataResponse(),
     "400": errorResponse("Invalid or expired reset token"),
     ...publicErrors,
    },
   },
  },
  "/api/auth/change-password": {
   post: {
    tags: ["Auth"],
    summary: "Change the current user's password (revoke all sessions)",
    security: [{ bearerAuth: [] }],
    requestBody: requestBody(changePasswordSchema),
    responses: {
     "200": dataResponse(),
     "400": errorResponse("Current password is incorrect"),
     ...errors,
    },
   },
  },
  "/api/auth/logout": {
   post: {
    tags: ["Auth"],
    summary: "Revoke the current user's refresh tokens (log out)",
    security: [{ bearerAuth: [] }],
    responses: { "200": ackResponse(), ...errors },
   },
  },
  "/api/users/profile": {
   get: {
    tags: ["Users"],
    summary: "Current app user and OpenEMR connection status",
    security: [{ bearerAuth: [] }],
    responses: {
     "200": jsonResponse("OK", "UserProfile"),
     ...errors,
    },
   },
  },
  "/api/users/update": {
   put: {
    tags: ["Users"],
    summary: "Update the current app user's profile",
    security: [{ bearerAuth: [] }],
    requestBody: requestBody(updateUserSchema),
    responses: { "200": jsonResponse("OK", "User"), ...errors },
   },
  },
  "/api/openemr/refresh": {
   post: {
    tags: ["Auth"],
    summary: "Refresh the current user's OpenEMR access token",
    security: [{ bearerAuth: [] }],
    responses: {
     "200": dataResponse(),
     "401": errors["401"],
     "500": errors["500"],
     "502": backedErrors["502"],
    },
   },
  },
  "/api/openemr/ping": {
   get: {
    tags: ["Auth"],
    summary: "Ping OpenEMR through the user's token (version)",
    security: [{ bearerAuth: [] }],
    responses: {
     "200": dataResponse(),
     "401": errors["401"],
     "500": errors["500"],
     "502": backedErrors["502"],
    },
   },
  },
  "/api/admin/stats": {
   get: {
    tags: ["Admin"],
    summary: "Dashboard metrics (patients, doctors, appointments, records)",
    security: [{ bearerAuth: [] }],
    responses: { "200": dataResponse(), ...backedErrors },
   },
  },
  "/api/admin/users": {
   get: {
    tags: ["Admin"],
    summary: "List OpenEMR users",
    security: [{ bearerAuth: [] }],
    responses: { "200": dataArrayResponse(), ...backedErrors },
   },
  },
  "/api/admin/facilities": {
   get: {
    tags: ["Admin"],
    summary: "List facilities",
    security: [{ bearerAuth: [] }],
    responses: { "200": dataArrayResponse(), ...backedErrors },
   },
  },
  "/api/doctors": {
   get: {
    tags: ["Doctors"],
    summary:
     "List practitioners (search by family/given/name; includes specialty/qualifications) — admin, patient",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(doctorListQuerySchema, "query"),
    responses: {
     "200": jsonResponse("OK", "PractitionerList"),
     ...backedErrors,
    },
   },
   post: {
    tags: ["Doctors"],
    summary: "Create a practitioner (admin)",
    security: [{ bearerAuth: [] }],
    requestBody: requestBody(doctorBodySchema),
    responses: {
     "201": jsonResponse("Created", "Practitioner"),
     ...backedErrors,
    },
   },
  },
  "/api/doctors/patients": {
   get: {
    tags: ["Doctors"],
    summary: "List the calling doctor's connected patients (doctor)",
    security: [{ bearerAuth: [] }],
    responses: { "200": jsonResponse("OK", "PatientList"), ...backedErrors },
   },
  },
  "/api/doctors/{id}": {
   get: {
    tags: ["Doctors"],
    summary:
     "Get a practitioner by id (includes specialty/qualifications) — admin, patient",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    responses: {
     "200": jsonResponse("OK", "Practitioner"),
     "404": errorResponse("Practitioner not found"),
     ...backedErrors,
    },
   },
   put: {
    tags: ["Doctors"],
    summary: "Update a practitioner (admin, doctor)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    requestBody: requestBody(doctorBodySchema),
    responses: {
     "200": jsonResponse("OK", "Practitioner"),
     "404": errorResponse("Practitioner not found"),
     ...backedErrors,
    },
   },
  },
  "/api/patients": {
   get: {
    tags: ["Patients"],
    summary: "List patients (search by given/family/gender/birthDate) — admin",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(patientListQuerySchema, "query"),
    responses: { "200": jsonResponse("OK", "PatientList"), ...backedErrors },
   },
   post: {
    tags: ["Patients"],
    summary: "Create a patient (admin)",
    security: [{ bearerAuth: [] }],
    requestBody: requestBody(patientBodySchema),
    responses: {
     "201": jsonResponse("Created", "Patient"),
     ...backedErrors,
    },
   },
  },
  "/api/patients/{id}": {
   get: {
    tags: ["Patients"],
    summary: "Get a patient by id (admin, doctor)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    responses: {
     "200": jsonResponse("OK", "Patient"),
     "404": errorResponse("Patient not found"),
     ...backedErrors,
    },
   },
   put: {
    tags: ["Patients"],
    summary: "Update a patient (admin, patient)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    requestBody: requestBody(patientBodySchema),
    responses: {
     "200": jsonResponse("OK", "Patient"),
     "404": errorResponse("Patient not found"),
     ...backedErrors,
    },
   },
  },
  "/api/appointments": {
   get: {
    tags: ["Appointments"],
    summary:
     "List appointments (doctors are scoped to their own; filter by patient/practitioner/date/status)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(appointmentListQuerySchema, "query"),
    responses: { "200": jsonResponse("OK", "AppointmentList"), ...backedErrors },
   },
   post: {
    tags: ["Appointments"],
    summary:
     "Book an appointment for the signed-in patient (starts pending) — patient",
    security: [{ bearerAuth: [] }],
    requestBody: requestBody(appointmentBodySchema),
    responses: {
     "201": jsonResponse("Created", "Appointment"),
     ...backedErrors,
    },
   },
  },
  "/api/appointments/categories": {
   get: {
    tags: ["Appointments"],
    summary: "List appointment categories (visit types)",
    security: [{ bearerAuth: [] }],
    responses: {
     "200": jsonArrayResponse("OK", "AppointmentCategory"),
     ...backedErrors,
    },
   },
  },
  "/api/appointments/slots": {
   get: {
    tags: ["Appointments"],
    summary: "List bookable slots for a provider on a day",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(slotsQuerySchema, "query"),
    responses: { "200": jsonArrayResponse("OK", "Slot"), ...backedErrors },
   },
  },
  "/api/appointments/{id}": {
   get: {
    tags: ["Appointments"],
    summary: "Get an appointment by id (local status overlay applied)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    responses: {
     "200": jsonResponse("OK", "Appointment"),
     "404": errorResponse("Appointment not found"),
     ...backedErrors,
    },
   },
   patch: {
    tags: ["Appointments"],
    summary:
     "Update appointment status, reschedule window or note (local overlay)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    requestBody: requestBody(appointmentUpdateSchema),
    responses: {
     "200": jsonResponse("OK", "Appointment"),
     "404": errorResponse("Appointment not found"),
     ...backedErrors,
    },
   },
   delete: {
    tags: ["Appointments"],
    summary: "Cancel/remove an appointment (deletes upstream in OpenEMR)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    responses: {
     "200": jsonResponse("OK", "Appointment"),
     "404": errorResponse("Appointment not found"),
     ...backedErrors,
    },
   },
  },
  "/api/appointments/{id}/accept": {
   post: {
    tags: ["Appointments"],
    summary:
     "Accept a pending appointment; sets status to awaiting-payment (doctor, admin)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    responses: {
     "200": jsonResponse("OK", "Appointment"),
     "404": errorResponse("Appointment not found"),
     ...backedErrors,
    },
   },
  },
  "/api/appointments/{id}/confirm": {
   post: {
    tags: ["Appointments"],
    summary:
     "Confirm an accepted appointment after payment; sets status to booked (doctor, admin)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    responses: {
     "200": jsonResponse("OK", "Appointment"),
     "404": errorResponse("Appointment not found"),
     ...backedErrors,
    },
   },
  },
  "/api/appointments/{id}/reschedule": {
   post: {
    tags: ["Appointments"],
    summary:
     "Reschedule a booked appointment before its start time (doctor, admin, patient)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    requestBody: requestBody(appointmentRescheduleSchema),
    responses: {
     "200": jsonResponse("OK", "Appointment"),
     "404": errorResponse("Appointment not found"),
     ...backedErrors,
    },
   },
  },
  "/api/appointments/{id}/done": {
   post: {
    tags: ["Appointments"],
    summary:
     "Mark an appointment as done after its scheduled start; sets status to fulfilled (doctor, admin)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    responses: {
     "200": jsonResponse("OK", "Appointment"),
     "404": errorResponse("Appointment not found"),
     ...backedErrors,
    },
   },
  },
  "/api/appointments/{id}/cancel": {
   post: {
    tags: ["Appointments"],
    summary: "Cancel an appointment (doctor, admin)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    responses: {
     "200": jsonResponse("OK", "Appointment"),
     "404": errorResponse("Appointment not found"),
     ...backedErrors,
    },
   },
  },
  "/api/emr-access/{patientId}/requests": {
   post: {
    tags: ["EMR Access"],
    summary:
     "Request time-limited access to a patient's EMR (doctor only; patient approves)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrAccessPatientParamSchema, "path", true),
    requestBody: requestBody(emrAccessRequestSchema),
    responses: { "201": dataResponse("Created"), ...errors },
   },
  },
  "/api/emr-access/requests": {
   get: {
    tags: ["EMR Access"],
    summary: "List the signed-in patient's EMR access requests (patient)",
    security: [{ bearerAuth: [] }],
    responses: { "200": dataArrayResponse(), ...errors },
   },
  },
  "/api/emr-access/requests/{requestId}": {
   patch: {
    tags: ["EMR Access"],
    summary: "Approve or deny an EMR access request (patient only)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrAccessRequestParamSchema, "path", true),
    requestBody: requestBody(emrAccessReviewSchema),
    responses: {
     "200": dataResponse(),
     "404": errorResponse("Access request not found"),
     ...errors,
    },
   },
  },
  "/api/emr/{patientId}/summary": {
   get: {
    tags: ["EMR"],
    summary:
     "Full clinical summary for a patient (includes who last attended and when)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrPatientParamSchema, "path", true),
    responses: { "200": dataResponse(), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/clinical/{kind}": {
   get: {
    tags: ["EMR"],
    summary:
     "Clinical records of one kind for a patient (conditions, allergies, medications, immunizations, procedures, encounters)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrClinicalParamSchema, "path", true),
    responses: { "200": dataArrayResponse(), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/vitals": {
   get: {
    tags: ["EMR"],
    summary: "Vital signs for a patient",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrPatientParamSchema, "path", true),
    responses: { "200": dataArrayResponse(), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/labs": {
   get: {
    tags: ["EMR"],
    summary: "Laboratory observations for a patient",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrPatientParamSchema, "path", true),
    responses: { "200": dataArrayResponse(), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/observations": {
   get: {
    tags: ["EMR"],
    summary: "List clinical observations for a patient",
    security: [{ bearerAuth: [] }],
    parameters: [
     ...paramsFrom(emrPatientParamSchema, "path", true),
     {
      name: "category",
      in: "query",
      required: false,
      description: "Filter observations by category",
      schema: { type: "string" },
     },
    ],
    responses: { "200": dataResponse(), ...backedErrors },
   },
   post: {
    tags: ["EMR"],
    summary: "Record a clinical observation on an encounter (doctor, admin)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrPatientParamSchema, "path", true),
    requestBody: requestBody(observationBodySchema),
    responses: { "201": dataResponse("Created"), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/observations/{observationId}": {
   get: {
    tags: ["EMR"],
    summary: "Get a single clinical observation for a patient",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrObservationParamSchema, "path", true),
    responses: {
     "200": jsonResponse("OK", "Observation"),
     "404": errorResponse("Observation not found"),
     ...backedErrors,
    },
   },
   put: {
    tags: ["EMR"],
    summary: "Update a recorded clinical observation (doctor, admin)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrObservationParamSchema, "path", true),
    requestBody: requestBody(observationUpdateSchema),
    responses: { "200": dataResponse(), ...backedErrors },
   },
   delete: {
    tags: ["EMR"],
    summary: "Delete a recorded clinical observation (doctor, admin)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrObservationParamSchema, "path", true),
    responses: { "200": dataResponse(), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/encounters": {
   get: {
    tags: ["EMR"],
    summary: "List encounters for a patient",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrPatientParamSchema, "path", true),
    responses: { "200": dataArrayResponse(), ...backedErrors },
   },
   post: {
    tags: ["EMR"],
    summary: "Create an encounter (visit) — doctor, admin",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrPatientParamSchema, "path", true),
    requestBody: requestBody(encounterBodySchema),
    responses: { "201": dataResponse("Created"), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/encounters/{encounterId}": {
   get: {
    tags: ["EMR"],
    summary: "Get an encounter by id",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrEncounterParamSchema, "path", true),
    responses: {
     "200": dataResponse(),
     "404": errorResponse("Encounter not found"),
     ...backedErrors,
    },
   },
  },
  "/api/emr/{patientId}/encounters/{encounterId}/vitals": {
   post: {
    tags: ["EMR"],
    summary: "Record vitals on an encounter (metric input; stored as imperial)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrEncounterParamSchema, "path", true),
    requestBody: requestBody(vitalsBodySchema),
    responses: { "201": dataResponse("Created"), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/encounters/{encounterId}/vitals/{vitalId}": {
   put: {
    tags: ["EMR"],
    summary: "Update a recorded vital signs entry",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrVitalItemParamSchema, "path", true),
    requestBody: requestBody(vitalsBodySchema),
    responses: { "200": dataResponse(), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/conditions": {
   post: {
    tags: ["EMR"],
    summary: "Record a problem/condition (ICD-10 coded) for a patient",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrPatientParamSchema, "path", true),
    requestBody: requestBody(conditionBodySchema),
    responses: { "201": dataResponse("Created"), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/conditions/{itemId}": {
   put: {
    tags: ["EMR"],
    summary: "Update a recorded condition",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrClinicalItemParamSchema, "path", true),
    requestBody: requestBody(conditionBodySchema),
    responses: { "200": dataResponse(), ...backedErrors },
   },
   delete: {
    tags: ["EMR"],
    summary: "Delete a recorded condition",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrClinicalItemParamSchema, "path", true),
    responses: { "200": dataResponse(), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/allergies": {
   post: {
    tags: ["EMR"],
    summary: "Record an allergy/intolerance for a patient",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrPatientParamSchema, "path", true),
    requestBody: requestBody(allergyBodySchema),
    responses: { "201": dataResponse("Created"), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/allergies/{itemId}": {
   put: {
    tags: ["EMR"],
    summary: "Update a recorded allergy",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrClinicalItemParamSchema, "path", true),
    requestBody: requestBody(allergyBodySchema),
    responses: { "200": dataResponse(), ...backedErrors },
   },
   delete: {
    tags: ["EMR"],
    summary: "Delete a recorded allergy",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrClinicalItemParamSchema, "path", true),
    responses: { "200": dataResponse(), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/medications": {
   post: {
    tags: ["EMR"],
    summary: "Record an active medication for a patient",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrPatientParamSchema, "path", true),
    requestBody: requestBody(medicationBodySchema),
    responses: { "201": dataResponse("Created"), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/medications/{itemId}": {
   put: {
    tags: ["EMR"],
    summary: "Update a recorded medication",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrClinicalItemParamSchema, "path", true),
    requestBody: requestBody(medicationBodySchema),
    responses: { "200": dataResponse(), ...backedErrors },
   },
   delete: {
    tags: ["EMR"],
    summary: "Delete a recorded medication",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrClinicalItemParamSchema, "path", true),
    responses: { "200": dataResponse(), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/encounters/{encounterId}/soap-notes": {
   get: {
    tags: ["EMR"],
    summary:
     "List SOAP notes on an encounter (with the recording clinician, when known)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrEncounterParamSchema, "path", true),
    responses: { "200": dataArrayResponse(), ...backedErrors },
   },
   post: {
    tags: ["EMR"],
    summary: "Record a SOAP note on an encounter (doctor, admin)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrEncounterParamSchema, "path", true),
    requestBody: requestBody(soapNoteBodySchema),
    responses: { "201": dataResponse("Created"), ...backedErrors },
   },
  },
  "/api/emr/{patientId}/encounters/{encounterId}/soap-notes/{noteId}": {
   get: {
    tags: ["EMR"],
    summary: "Get a SOAP note by id (with the recording clinician, when known)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrSoapNoteParamSchema, "path", true),
    responses: {
     "200": dataResponse(),
     "404": errorResponse("SOAP note not found"),
     ...backedErrors,
    },
   },
   put: {
    tags: ["EMR"],
    summary: "Update a SOAP note (doctor, admin)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(emrSoapNoteParamSchema, "path", true),
    requestBody: requestBody(soapNoteBodySchema),
    responses: { "200": dataResponse(), ...backedErrors },
   },
  },
  "/api/prescriptions": {
   get: {
    tags: ["Prescriptions"],
    summary:
     "List prescriptions (patients see only their own; staff need patient_uuid)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(prescriptionListQuerySchema, "query"),
    responses: { "200": dataResponse(), ...backedErrors },
   },
   post: {
    tags: ["Prescriptions"],
    summary: "Write a prescription to the patient's OpenEMR chart (doctor, admin)",
    security: [{ bearerAuth: [] }],
    requestBody: requestBody(prescriptionBodySchema),
    responses: { "201": dataResponse("Created"), ...backedErrors },
   },
  },
  "/api/prescriptions/{id}": {
   get: {
    tags: ["Prescriptions"],
    summary: "Get a prescription by id (doctor, admin)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    responses: {
     "200": dataResponse(),
     "404": errorResponse("Prescription not found"),
     ...backedErrors,
    },
   },
   delete: {
    tags: ["Prescriptions"],
    summary: "Delete a prescription (doctor, admin)",
    security: [{ bearerAuth: [] }],
    parameters: [
     ...paramsFrom(idParamSchema, "path", true),
     {
      name: "patientId",
      in: "query",
      required: false,
      description: "Patient whose chart to remove the prescription from",
      schema: { type: "string" },
     },
    ],
    responses: {
     "200": dataResponse(),
     "404": errorResponse("Prescription not found"),
     ...backedErrors,
    },
   },
  },
  "/api/schedules/{practitionerId}": {
   get: {
    tags: ["Schedules"],
    summary: "Working-hours schedule for a provider (OpenEMR fallback applied)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(practitionerParamSchema, "path", true),
    responses: { "200": dataResponse(), ...backedErrors },
   },
   put: {
    tags: ["Schedules"],
    summary:
     "Update the provider's working-hours schedule (full replacement) — admin, doctor",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(practitionerParamSchema, "path", true),
    requestBody: requestBody(scheduleBodySchema),
    responses: { "200": dataResponse(), ...backedErrors },
   },
  },
  "/api/waitlist": {
   get: {
    tags: ["Waitlist"],
    summary: "List waitlist entries (patients see only their own)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(waitlistQuerySchema, "query"),
    responses: { "200": dataResponse(), ...errors },
   },
   post: {
    tags: ["Waitlist"],
    summary: "Request an earlier appointment (patients book for themselves)",
    security: [{ bearerAuth: [] }],
    requestBody: requestBody(waitlistBodySchema),
    responses: { "201": dataResponse("Created"), ...errors },
   },
  },
  "/api/waitlist/{id}": {
   delete: {
    tags: ["Waitlist"],
    summary: "Remove a waitlist entry",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    responses: {
     "200": dataResponse(),
     "404": errorResponse("Waitlist entry not found"),
     ...errors,
    },
   },
  },
  "/api/conversations": {
   get: {
    tags: ["Messaging"],
    summary: "List conversation threads the caller participates in",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(threadListQuerySchema, "query"),
    responses: { "200": dataResponse(), ...errors },
   },
   post: {
    tags: ["Messaging"],
    summary: "Start a conversation",
    security: [{ bearerAuth: [] }],
    requestBody: requestBody(threadBodySchema),
    responses: { "201": dataResponse("Created"), ...errors },
   },
  },
  "/api/conversations/{id}/messages": {
   get: {
    tags: ["Messaging"],
    summary: "List messages in a conversation",
    security: [{ bearerAuth: [] }],
    parameters: [
     ...paramsFrom(idParamSchema, "path", true),
     ...paramsFrom(threadListQuerySchema, "query"),
    ],
    responses: {
     "200": dataResponse(),
     "404": errorResponse("Conversation not found"),
     ...errors,
    },
   },
   post: {
    tags: ["Messaging"],
    summary: "Send a message (notifies the other party)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    requestBody: requestBody(messageBodySchema),
    responses: {
     "201": dataResponse("Created"),
     "404": errorResponse("Conversation not found"),
     ...errors,
    },
   },
  },
  "/api/conversations/{id}/read": {
   post: {
    tags: ["Messaging"],
    summary: "Mark a conversation as read",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    responses: {
     "200": dataResponse(),
     "404": errorResponse("Conversation not found"),
     ...errors,
    },
   },
  },
  "/api/notifications": {
   get: {
    tags: ["Notifications"],
    summary: "List the caller's notifications (optionally unread only)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(notificationQuerySchema, "query"),
    responses: { "200": dataResponse(), ...errors },
   },
  },
  "/api/notifications/read-all": {
   post: {
    tags: ["Notifications"],
    summary: "Mark every notification as read",
    security: [{ bearerAuth: [] }],
    responses: { "200": dataResponse(), ...errors },
   },
  },
  "/api/notifications/{id}/read": {
   post: {
    tags: ["Notifications"],
    summary: "Mark a notification as read",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(idParamSchema, "path", true),
    responses: {
     "200": dataResponse(),
     "404": errorResponse("Notification not found"),
     ...errors,
    },
   },
  },
  "/api/lab/orders": {
   get: {
    tags: ["Lab"],
    summary:
     "List lab orders (patients see their own; staff filter by patientId/status)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(labOrderListQuerySchema, "query"),
    responses: { "200": dataResponse(), ...backedErrors },
   },
   post: {
    tags: ["Lab"],
    summary: "Create a lab order (doctor, admin)",
    security: [{ bearerAuth: [] }],
    requestBody: requestBody(labOrderBodySchema),
    responses: { "201": dataResponse("Created"), ...backedErrors },
   },
  },
  "/api/lab/results": {
   get: {
    tags: ["Lab"],
    summary:
     "List lab results (by orderId or patientId; patients see only their own)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(labResultListQuerySchema, "query"),
    responses: { "200": dataResponse(), ...backedErrors },
   },
   post: {
    tags: ["Lab"],
    summary:
     "Record lab results against an order (lab, admin; notifies the ordering doctor)",
    security: [{ bearerAuth: [] }],
    requestBody: requestBody(labResultBodySchema),
    responses: { "201": dataResponse("Created"), ...backedErrors },
   },
  },
  "/api/lab/results/{resultId}": {
   get: {
    tags: ["Lab"],
    summary: "Get a single lab result by result id (uuid)",
    security: [{ bearerAuth: [] }],
    parameters: paramsFrom(labResultParamSchema, "path", true),
    responses: {
     "200": jsonResponse("OK", "LabResult"),
     "404": errorResponse("Lab result not found"),
     ...backedErrors,
    },
   },
  },
 },
};

export const options: Record<string, unknown> = {
 explorer: true,
 customSiteTitle: "E-Dokita EMR API Docs",
};

export default spec;
