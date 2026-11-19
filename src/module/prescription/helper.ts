/** @format */

import type { CreatePrescriptionInput } from "@module/prescription/prescription.service.ts";
import { setDefined } from "@shared/util/object.ts";

export function buildPrescriptionPayload(
 input: CreatePrescriptionInput,
 pid: string,
): Record<string, unknown> {
 const payload: Record<string, unknown> = {
  patient_id: Number(pid),
  drug: input.drug,
 };

 const set = setDefined(payload);
 set("drug_id", input.drugId);
 set("rxnorm_drugcode", input.rxnormDrugcode);
 set("dosage", input.dosage);
 set("quantity", input.quantity);
 set("size", input.size);
 set("unit", input.unit);
 set("route", input.route);
 set("interval", input.interval);
 set("refills", input.refills);
 set("per_refill", input.perRefill);
 set("form", input.form);
 set("note", input.note);
 set("medication", input.medication);
 set("substitute", input.substitute);
 set("start_date", input.startDate);
 set("end_date", input.endDate);
 set("diagnosis", input.diagnosis);
 set("encounter", input.encounter);
 set("request_intent", input.requestIntent);
 set("request_intent_title", input.requestIntentTitle);
 set("usage_category", input.usageCategory);
 set("usage_category_title", input.usageCategoryTitle);
 set("drug_dosage_instructions", input.drugDosageInstructions);

 return payload;
}
