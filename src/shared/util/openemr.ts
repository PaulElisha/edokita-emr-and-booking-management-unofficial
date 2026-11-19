/** @format */

import { isUuid } from "@shared/util/uuid.ts";

export const patientRef = (
 patientId: string | undefined,
): Record<string, string> => {
 if (!patientId) return {};
 return isUuid(patientId)
  ? { patient_uuid: patientId }
  : { patient_id: patientId };
};
