// Public entry point of the campaigns module (feature 009). Other modules import only this file or react to
// its domain events. Campaigns read content only through the content module's public index.
export {
  CampaignService,
  CreateCampaignSchema,
  AddRecipientsSchema,
  DecisionSchema,
  type CampaignSettings,
} from "./campaigns.js";
export {
  MessageService,
  EditPersonalSchema,
  type MessageView,
  type MessageSettings,
} from "./messages.js";
export { SendService, SEND_QUEUE, RELEASE_QUEUE, type SendSettings } from "./send.js";
export {
  EmailSettingsService,
  activeIdentity,
  approvedPolicy,
  type IdentityView,
  type PolicyView,
} from "./settings.js";
export { UnsubscribeService } from "./unsubscribe.js";
export { DeliveryEvents, type DeliveryEventInput } from "./delivery-events.js";
export { registerCampaignRoutes, type CampaignRouteDeps } from "./routes.js";
export {
  messageByProviderId,
  messageByThreadRef,
  recipientOfMessage,
  latestMessageToHash,
  unsubscribeUrlsFor,
  replyContactability,
  replySender,
  recipientAddress,
  type SentMessageRef,
} from "./engagement-read.js";
export { campaignOfMessage, messagesSentTo } from "./pipeline-read.js";
