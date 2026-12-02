// Public entry point of the opportunities module (feature 008): scope requests for a paid engagement. Other
// modules import only this file or react to its domain events. This module reads from qualification; the
// qualification module never imports it.
export {
  ScopeRequestService,
  CreateScopeSchema,
  ReviseScopeSchema,
  WithdrawSchema,
  type ScopeRequestDto,
  type ScopeRevisionDto,
} from "./scope-requests.js";
export { registerOpportunityRoutes, type OpportunityRouteDeps } from "./routes.js";
