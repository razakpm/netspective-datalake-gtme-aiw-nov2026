// SES event-publishing records to normalised kinds (feature 010, research R-04). Pure.

export type EmailEventKind =
  | "delivered"
  | "bounced_hard"
  | "bounced_soft"
  | "complained"
  | "rejected"
  | "deferred"
  | "opened"
  | "clicked"
  | "unsubscribed";

export type NormalisedSesEvent =
  | { ignored: false; kind: EmailEventKind; providerMessageId: string; occurredAt: string }
  | { ignored: true; reason: "unknown_type" | "malformed" };

type Rec = Record<string, unknown>;
const obj = (v: unknown): Rec | undefined => (v && typeof v === "object" ? (v as Rec) : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

export function normaliseSesEvent(json: unknown): NormalisedSesEvent {
  const e = obj(json);
  const mail = obj(e?.["mail"]);
  const id = str(mail?.["messageId"]);
  const type = str(e?.["eventType"] ?? e?.["notificationType"]);
  if (!e || !id || !type) return { ignored: true, reason: "malformed" };
  const at = (part: string) => str(obj(e[part])?.["timestamp"]) ?? str(mail?.["timestamp"]) ?? "";
  const make = (kind: EmailEventKind, part: string): NormalisedSesEvent => ({
    ignored: false,
    kind,
    providerMessageId: id,
    occurredAt: at(part),
  });
  switch (type) {
    case "Delivery":
      return make("delivered", "delivery");
    case "Bounce":
      return make(
        str(obj(e["bounce"])?.["bounceType"]) === "Permanent" ? "bounced_hard" : "bounced_soft",
        "bounce",
      );
    case "Complaint":
      return make("complained", "complaint");
    case "Reject":
      return make("rejected", "reject");
    case "DeliveryDelay":
      return make("deferred", "deliveryDelay");
    case "Open":
      return make("opened", "open");
    case "Click":
      return make("clicked", "click");
    case "Subscription":
      return make("unsubscribed", "subscription");
    default:
      return { ignored: true, reason: "unknown_type" };
  }
}

/** Status precedence for a message: complaint > hard bounce > rejected > delivered > deferred. */
const RANK: Partial<Record<EmailEventKind, number>> = {
  complained: 5,
  bounced_hard: 4,
  rejected: 3,
  delivered: 2,
  deferred: 1,
};
export function strongerStatus(
  current: EmailEventKind | null,
  next: EmailEventKind,
): EmailEventKind | null {
  const r = RANK[next];
  if (r === undefined) return current;
  return current === null || r > (RANK[current] ?? 0) ? next : current;
}
