// Public entry point of the contacts module (feature 002 slice built in feature 006). Other modules import
// only this file or react to its domain events.
export {
  ContactsService,
  type ContactsSettings,
  type FindOrCreate,
  type WriteContext,
} from "./service.js";
export {
  SuppressionService,
  SuppressionInputSchema,
  checkSuppression,
  type SuppressionSubject,
} from "./suppression.js";
export {
  latestBasis,
  accountOfContact,
  buyerRoleOf,
  contactById,
  contactIdByEmailHash,
  isPersonalAddress,
} from "./repository.js";
export { applyOptOut, optOutsOf, type OptOutInput, type OptOutResult } from "./opt-out.js";
export { contactsOfAccount } from "./intent-read.js";
export { registerContactRoutes, type ContactRouteDeps } from "./routes.js";
export { ContactConflictResolver } from "./conflicts.js";
export { contactEligibility } from "./routes-records.js";
export { CONTACT_CSV, makeContactRowProcessor, resolveAccount } from "./import.js";
