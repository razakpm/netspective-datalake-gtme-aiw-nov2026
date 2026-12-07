// Public entry point of the engagement module (feature 006). Other modules import only this file or react
// to its domain events.
export { NoticeService, NoticeInputSchema, type NoticeView } from "./notice.js";
export { ConsentLookup, consentWithdrawn, recordConsent } from "./consent.js";
export { PriorLookup } from "./prior.js";
export { loadRequestForWorkshop, type WorkshopRequestSource } from "./workshop-source.js";
export { DeliveryService, DOWNLOAD_PATH, type DeliverySettings } from "./delivery.js";
export {
  RequestService,
  PublicRequestSchema,
  type IntakeValidator,
  type Receipt,
  type RequestSettings,
} from "./requests.js";
export { registerPublicRoutes, type PublicRouteDeps } from "./public-routes.js";
export { FORMS, FORM_SLUGS, FORM_ORG_TYPES, isFormSlug, type FormSlug } from "./public-forms.js";
export { signFormToken, checkFormToken, honeypotFilled } from "./abuse.js";
export { registerEngagementRoutes, type EngagementRouteDeps } from "./routes.js";
export { requestFacts } from "./request-facts.js";
export {
  NO_QUALIFICATION_FACTS,
  NO_WORKSHOP_FACTS,
  type EngagementPorts,
  type QualificationFacts,
  type WorkshopFacts,
} from "./ports.js";
export { recordEngagement, type EngagementInput } from "./engagement-events.js";
export { WebhookSourceService, UpdateSourceSchema } from "./webhook-sources.js";
export {
  WebhookIngress,
  PROCESS_QUEUE,
  type IngressSettings,
  type OversizedInboundHandler,
} from "./webhook-ingress.js";
export { InboundReplies, decodeInbound, type InboundSettings } from "./inbound.js";
export { WebhookProcessor } from "./webhook-process.js";
export { registerWebhookRoutes, type WebhookRouteDeps } from "./routes-webhooks.js";
export { ReplyService } from "./replies.js";
export { callReplyModel, type ReplyModelDeps } from "./classify.js";
export { registerReplyRoutes, type ReplyRouteDeps } from "./routes-replies.js";
export { EngagementProjector, PROJECT_QUEUE, PROJECTED_EVENT_TYPES } from "./projector.js";
export { EngagementHistoryService } from "./history.js";
export { registerHistoryRoutes, type HistoryRouteDeps } from "./routes-history.js";
export { ExtractService } from "./extracts.js";
export { DraftService, REPLY_SEND_QUEUE, type DraftDeps } from "./drafts.js";
export { registerDraftRoutes, type DraftRouteDeps } from "./routes-drafts.js";
export { EngagementRetention, RETENTION_QUEUE } from "./retention.js";
export {
  accountEngagementFacts,
  accountOfReply,
  type IntentEngagementFacts,
} from "./intent-read.js";
export {
  replyResponseTimes,
  isConfirmedReplyExtract,
  offerRequestSource,
} from "./pipeline-read.js";
