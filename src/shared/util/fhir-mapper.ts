/** @format */
import { differenceInYears, isBefore } from "date-fns";
import { IDENTIFIER_SYSTEM } from "@shared/util/fhir.ts";
import type {
  FhirAddress,
  FhirAppointment,
  FhirClinicalResource,
  FhirCodeableConcept,
  FhirEncounter,
  FhirHumanName,
  FhirPatient,
  FhirPractitioner,
  FhirReference,
} from "@shared/types/fhir.ts";

interface NameParts {
  given: string;
  family: string;
  fullName: string;
}

interface MappedAddress {
  line: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}

export interface MappedPatient extends NameParts {
  id?: string;
  pid?: string;
  resourceType: string;
  gender?: string;
  birthDate?: string;
  ageYears?: number;
  active: boolean;
  phone?: string;
  email?: string;
  address?: MappedAddress;
}

export interface MappedQualification {
 npi?: string;
 specialty?: string;
}

export interface MappedPractitioner extends NameParts {
 id?: string;
 resourceType: string;
 active: boolean;
 title?: string;
 suffix?: string;
 email?: string;
 phone?: string;
 mobile?: string;
 homePhone?: string;
 fax?: string;
 address?: MappedAddress;
 qualifications: MappedQualification[];
 npi?: string;
 specialty?: string;
 physicianType?: string;
 stateLicenseNumber?: string;
}

export interface MappedProvider {
  id?: string;
  name?: string;
}

export interface MappedClinical {
  id?: string;
  resourceType: string;
  kind: string;
  provider?: MappedProvider;
  code?: string;
  category: string[];
  clinicalStatus?: string;
  verificationStatus?: string;
  status?: string;
  onset?: string;
  recordedDate?: string;
  date?: string;
  value?: { value?: number | string; unit?: string };
  subjectId?: string;
  encounterId?: string;
  authoredAt?: string;
}

export interface MappedParticipant {
 role?: string;
 type: string[];
 actorType?: string;
 actorId?: string;
 actorDisplay?: string;
 status?: string;
}

export interface MappedAppointment {
 id?: string;
 resourceType: string;
 status?: string;
 start?: string;
 end?: string;
 type?: string;
 typeCode?: string;
 description?: string;
 participants: MappedParticipant[];
 patientId?: string;
 doctorId?: string;
 locationId?: string;
}

export interface MappedEncounter {
  id?: string;
  resourceType: string;
  status?: string;
  class?: string;
  type: string[];
  reasonCode: string[];
  start?: string;
  end?: string;
  subjectId?: string;
  provider?: MappedProvider;
  authoredAt?: string;
}

export function conceptText(concept?: FhirCodeableConcept): string | undefined {
  if (!concept) return undefined;
  return concept.text ?? concept.coding?.[0]?.display ?? concept.coding?.[0]?.code;
}

function normalizeName(name?: FhirHumanName[]): NameParts {
  const official = name?.find((n) => n.use === "official") ?? name?.[0];
  if (!official) return { given: "", family: "", fullName: "" };
  return {
    given: official.given?.join(" ") ?? "",
    family: official.family ?? "",
    fullName: [official.given?.join(" "), official.family].filter(Boolean).join(" "),
  };
}

export function referenceId(ref?: FhirReference): string | undefined {
  return ref?.reference?.split("/").pop();
}

function mapAddress(address?: FhirAddress): MappedAddress | undefined {
  if (!address) return undefined;
  return {
    line: address.line?.join(", ") ?? "",
    city: address.city,
    state: address.state,
    postalCode: address.postalCode,
    country: address.country,
  };
}

export function mapPatient(patient: FhirPatient): MappedPatient {
  const name = normalizeName(patient.name);
  const homePhone = patient.telecom?.find((t) => t.system === "phone");
  const email = patient.telecom?.find((t) => t.system === "email");
  return {
    id: patient.id,
    pid: patient.identifier?.find(
      (i) => i.system === IDENTIFIER_SYSTEM.patientPid,
    )?.value,
    resourceType: patient.resourceType,
    ...name,
    gender: patient.gender,
    birthDate: patient.birthDate,
    ageYears: patient.birthDate ? calcAge(patient.birthDate) : undefined,
    active: patient.active ?? true,
    phone: homePhone?.value,
    email: email?.value,
    address: mapAddress(patient.address?.[0]),
  };
}

export function mapPractitioner(p: FhirPractitioner): MappedPractitioner {
  const name = normalizeName(p.name);
  const official = p.name?.find((n) => n.use === "official") ?? p.name?.[0];
  const telecomValue = (system: string, use?: string): string | undefined =>
    p.telecom?.find((t) => t.system === system && (use === undefined || t.use === use))?.value;
  const identifier = p.identifier ?? [];
  const npi = identifier.find((i) => i.system === IDENTIFIER_SYSTEM.npi)?.value;
  const stateLicenseNumber = identifier.find(
    (i) => i.system === IDENTIFIER_SYSTEM.stateLicense,
  )?.value;
  const quals: MappedQualification[] = (p.qualification ?? []).map((q) => ({
    npi: q.identifier?.find((i) => i.value)?.value,
    specialty: conceptText(q.code),
  }));
  return {
    id: p.id,
    resourceType: p.resourceType,
    ...name,
    active: p.active ?? true,
    title: official?.prefix?.[0],
    suffix: official?.suffix?.[0],
    email: telecomValue("email"),
    phone: telecomValue("phone", "work") ?? telecomValue("phone"),
    mobile: telecomValue("phone", "mobile"),
    homePhone: telecomValue("phone", "home"),
    fax: telecomValue("fax"),
    address: mapAddress(p.address?.[0]),
    qualifications: quals,
    npi: npi ?? quals.find((q) => q.npi)?.npi,
    specialty: quals.find((q) => q.specialty)?.specialty,
    stateLicenseNumber,
  };
}

function clinicalCode(r: FhirClinicalResource): string | undefined {
  if ("code" in r) return conceptText(r.code);
  if ("medicationCodeableConcept" in r) return conceptText(r.medicationCodeableConcept);
  if ("vaccineCode" in r) return conceptText(r.vaccineCode);
  return undefined;
}

function clinicalCategory(r: FhirClinicalResource): string[] {
  if (!("category" in r) || !r.category) return [];
  const cats = Array.isArray(r.category) ? r.category : [r.category];
  return cats
    .map((c) => (typeof c === "string" ? c : conceptText(c)))
    .filter((c): c is string => Boolean(c));
}

function clinicalOnset(r: FhirClinicalResource): string | undefined {
  if ("onsetDateTime" in r) return r.onsetDateTime;
  if ("onsetPeriod" in r) return r.onsetPeriod?.start;
  if ("onsetString" in r) return r.onsetString;
  return undefined;
}

function clinicalDate(r: FhirClinicalResource): string | undefined {
  if ("occurrenceDateTime" in r) return r.occurrenceDateTime;
  if ("occurrenceString" in r) return r.occurrenceString;
  if ("performedDateTime" in r) return r.performedDateTime;
  if ("performedPeriod" in r) return r.performedPeriod?.start;
  if ("performedString" in r) return r.performedString;
  if ("authoredOn" in r) return r.authoredOn;
  return undefined;
}

function clinicalSubjectId(r: FhirClinicalResource): string | undefined {
  if ("subject" in r) return referenceId(r.subject);
  if ("patient" in r) return referenceId(r.patient);
  return undefined;
}

export function mapClinical(
  resource: FhirClinicalResource,
  kind: string,
): MappedClinical {
  const providerId =
    "requester" in resource ? referenceId(resource.requester) : undefined;
  return {
    id: resource.id,
    resourceType: resource.resourceType,
    kind,
    provider: providerId ? { id: providerId } : undefined,
    code: clinicalCode(resource),
    category: clinicalCategory(resource),
    clinicalStatus:
      "clinicalStatus" in resource
        ? conceptText(resource.clinicalStatus)
        : undefined,
    verificationStatus:
      "verificationStatus" in resource
        ? conceptText(resource.verificationStatus)
        : undefined,
    status: "status" in resource ? resource.status : undefined,
    onset: clinicalOnset(resource),
    recordedDate:
      "recordedDate" in resource ? resource.recordedDate : undefined,
    date: clinicalDate(resource),
    subjectId: clinicalSubjectId(resource),
    encounterId: referenceId(resource.encounter),
  };
}

const PRESERVED_APPOINTMENT_STATUSES = new Set([
 "pending",
 "proposed",
 "waitlist",
 "arrived",
 "checked-in",
 "cancelled",
 "noshow",
 "entered-in-error",
 "fulfilled",
]);

function appointmentStatus(a: FhirAppointment): string | undefined {
 if (!a.status) return undefined;
 if (PRESERVED_APPOINTMENT_STATUSES.has(a.status)) return a.status;
 const at = a.end ?? a.start;
 if (!at) return a.status;
 return isBefore(new Date(at), new Date()) ? "fulfilled" : "booked";
}

export function mapAppointment(a: FhirAppointment): MappedAppointment {
 const participants: MappedParticipant[] = (a.participant ?? []).map((p) => ({
  role: p.type?.[0]?.coding?.[0]?.code,
  type: (p.type ?? []).map(conceptText).filter((t): t is string => Boolean(t)),
  actorType: p.actor?.type ?? p.actor?.reference?.split("/")[0],
  actorId: referenceId(p.actor),
  actorDisplay: p.actor?.display,
  status: p.status,
 }));
 const byRole = (code: string): string | undefined =>
  participants.find((p) => p.role === code)?.actorId;
 const byActor = (actorType: string): string | undefined =>
  participants.find((p) => p.actorType === actorType)?.actorId;
 return {
  id: a.id,
  resourceType: a.resourceType,
  status: appointmentStatus(a),
  start: a.start,
  end: a.end,
  type: conceptText(a.appointmentType),
  typeCode: a.appointmentType?.coding?.[0]?.code,
  description: a.description,
  participants,
  patientId: byRole("PART") ?? byActor("Patient"),
  doctorId: byRole("PPRF") ?? byActor("Practitioner") ?? byActor("Person"),
  locationId: byRole("LOC") ?? byActor("Location"),
 };
}

export function mapEncounter(e: FhirEncounter): MappedEncounter {
  const performer = (e.participant ?? []).find((p) => {
    const role = p.type?.[0]?.coding?.[0]?.code;
    const actorType =
      p.individual?.type ?? p.individual?.reference?.split("/")[0];
    return (
      role === "PPRF" || actorType === "Practitioner" || actorType === "Person"
    );
  });
  const providerId = referenceId(performer?.individual);
  return {
    id: e.id,
    resourceType: e.resourceType,
    status: e.status,
    class: e.class?.display ?? e.class?.code,
    type: (e.type ?? []).map(conceptText).filter((t): t is string => Boolean(t)),
    reasonCode: (e.reasonCode ?? [])
      .map(conceptText)
      .filter((c): c is string => Boolean(c)),
    start: e.period?.start,
    end: e.period?.end,
    subjectId: referenceId(e.subject),
    provider: providerId ? { id: providerId } : undefined,
  };
}

export function calcAge(birthDate: string): number {
 const age = differenceInYears(new Date(), new Date(birthDate));
 return age < 0 ? 0 : age;
}
