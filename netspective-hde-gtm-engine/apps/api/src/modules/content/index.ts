// Public entry point of the content module (feature 009). Other modules import only this file or react to
// its domain events. `campaigns` reads content through here; content never imports campaigns.
export {
  OpportunityService,
  CreateOpportunitySchema,
  TransitionSchema,
  type OpportunityView,
  type OpportunitySettings,
} from "./opportunities.js";
export { registerContentRoutes, type ContentRouteDeps } from "./routes.js";
export {
  AssetService,
  SaveVersionSchema,
  ReviewSchema,
  type AssetView,
  type VersionView,
  type ReviewStatus,
} from "./assets.js";
export { ContentAssistant, DraftRequestSchema } from "./assistant.js";
export { checkContext as checkContextFor } from "./check-context.js";
