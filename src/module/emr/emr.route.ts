/** @format */

import { authenticate, withOpenEMR } from "@middleware/authenticate.ts";
import roleGuard from "@middleware/role-guard.ts";
import { validate } from "@middleware/validate.ts";
import EmrController from "@module/emr/emr.controller.ts";
import { requireEmrAccess } from "@module/emr-access/emr-access.middleware.ts";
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
import { authUserSchema } from "@module/user/helper.ts";
import { Router } from "express";

class EmrRouter {
 router: Router;

 constructor() {
  this.router = Router();
  this.initializeRoutes();
 }

 initializeRoutes() {
  this.router.use(authenticate, validate(authUserSchema, "user"), withOpenEMR);

  this.router.use("/:patientId", requireEmrAccess);

  this.router.get(
   "/:patientId/summary",
   roleGuard("admin", "doctor", "patient"),
   validate(emrPatientParamSchema, "params"),
   EmrController.summary,
  );
  this.router.get(
   "/:patientId/clinical/:kind",
   roleGuard("admin", "doctor", "patient"),
   validate(emrClinicalParamSchema, "params"),
   EmrController.clinical,
  );
  this.router.get(
   "/:patientId/vitals",
   roleGuard("admin", "doctor", "patient"),
   validate(emrPatientParamSchema, "params"),
   EmrController.vitals,
  );
  this.router.get(
   "/:patientId/labs",
   roleGuard("admin", "doctor", "patient"),
   validate(emrPatientParamSchema, "params"),
   EmrController.labs,
  );
  this.router.get(
   "/:patientId/observations",
   roleGuard("admin", "doctor", "patient"),
   validate(emrPatientParamSchema, "params"),
   EmrController.observations,
  );
  this.router.post(
   "/:patientId/observations",
   roleGuard("admin", "doctor"),
   validate(emrPatientParamSchema, "params"),
   validate(observationBodySchema),
   EmrController.createObservation,
  );
  this.router.get(
   "/:patientId/observations/:observationId",
   roleGuard("admin", "doctor", "patient"),
   validate(emrObservationParamSchema, "params"),
   EmrController.observation,
  );
  this.router.put(
   "/:patientId/observations/:observationId",
   roleGuard("admin", "doctor"),
   validate(emrObservationParamSchema, "params"),
   validate(observationUpdateSchema),
   EmrController.updateObservation,
  );
  this.router.delete(
   "/:patientId/observations/:observationId",
   roleGuard("admin", "doctor"),
   validate(emrObservationParamSchema, "params"),
   EmrController.deleteObservation,
  );
  this.router.get(
   "/:patientId/encounters",
   roleGuard("admin", "doctor", "patient"),
   validate(emrPatientParamSchema, "params"),
   EmrController.encounters,
  );
  this.router.get(
   "/:patientId/encounters/:encounterId",
   roleGuard("admin", "doctor", "patient"),
   validate(emrEncounterParamSchema, "params"),
   EmrController.encounter,
  );

  this.router.post(
   "/:patientId/encounters",
   roleGuard("admin", "doctor"),
   validate(emrPatientParamSchema, "params"),
   validate(encounterBodySchema),
   EmrController.createEncounter,
  );
  this.router.post(
   "/:patientId/encounters/:encounterId/vitals",
   roleGuard("admin", "doctor"),
   validate(emrEncounterParamSchema, "params"),
   validate(vitalsBodySchema),
   EmrController.recordVitals,
  );
  this.router.put(
   "/:patientId/encounters/:encounterId/vitals/:vitalId",
   roleGuard("admin", "doctor"),
   validate(emrVitalItemParamSchema, "params"),
   validate(vitalsBodySchema),
   EmrController.updateVitals,
  );

  this.router.post(
   "/:patientId/conditions",
   roleGuard("admin", "doctor"),
   validate(emrPatientParamSchema, "params"),
   validate(conditionBodySchema),
   EmrController.createCondition,
  );
  this.router.put(
   "/:patientId/conditions/:itemId",
   roleGuard("admin", "doctor"),
   validate(emrClinicalItemParamSchema, "params"),
   validate(conditionBodySchema),
   EmrController.updateCondition,
  );
  this.router.delete(
   "/:patientId/conditions/:itemId",
   roleGuard("admin", "doctor"),
   validate(emrClinicalItemParamSchema, "params"),
   EmrController.deleteCondition,
  );

  this.router.post(
   "/:patientId/allergies",
   roleGuard("admin", "doctor"),
   validate(emrPatientParamSchema, "params"),
   validate(allergyBodySchema),
   EmrController.createAllergy,
  );
  this.router.put(
   "/:patientId/allergies/:itemId",
   roleGuard("admin", "doctor"),
   validate(emrClinicalItemParamSchema, "params"),
   validate(allergyBodySchema),
   EmrController.updateAllergy,
  );
  this.router.delete(
   "/:patientId/allergies/:itemId",
   roleGuard("admin", "doctor"),
   validate(emrClinicalItemParamSchema, "params"),
   EmrController.deleteAllergy,
  );

  this.router.post(
   "/:patientId/medications",
   roleGuard("admin", "doctor"),
   validate(emrPatientParamSchema, "params"),
   validate(medicationBodySchema),
   EmrController.createMedication,
  );
  this.router.put(
   "/:patientId/medications/:itemId",
   roleGuard("admin", "doctor"),
   validate(emrClinicalItemParamSchema, "params"),
   validate(medicationBodySchema),
   EmrController.updateMedication,
  );
  this.router.delete(
   "/:patientId/medications/:itemId",
   roleGuard("admin", "doctor"),
   validate(emrClinicalItemParamSchema, "params"),
   EmrController.deleteMedication,
  );

  this.router.get(
   "/:patientId/encounters/:encounterId/soap-notes",
   roleGuard("admin", "doctor", "patient"),
   validate(emrEncounterParamSchema, "params"),
   EmrController.soapNotes,
  );
  this.router.get(
   "/:patientId/encounters/:encounterId/soap-notes/:noteId",
   roleGuard("admin", "doctor", "patient"),
   validate(emrSoapNoteParamSchema, "params"),
   EmrController.soapNote,
  );
  this.router.post(
   "/:patientId/encounters/:encounterId/soap-notes",
   roleGuard("admin", "doctor"),
   validate(emrEncounterParamSchema, "params"),
   validate(soapNoteBodySchema),
   EmrController.createSoapNote,
  );
  this.router.put(
   "/:patientId/encounters/:encounterId/soap-notes/:noteId",
   roleGuard("admin", "doctor"),
   validate(emrSoapNoteParamSchema, "params"),
   validate(soapNoteBodySchema),
   EmrController.updateSoapNote,
  );
 }
}

const emrRouter = new EmrRouter().router;
export default emrRouter;
