import type { SqliteDatabase, Tx } from "@gtm/db";
import type { EngagementKind } from "@gtm/domain";
import { recipientOfMessage } from "../campaigns/index.js";
import { signalsByIds } from "../signals/index.js";
import { recordEngagement } from "./engagement-events.js";
import type { EngagementPorts } from "./ports.js";
import { requestFacts } from "./request-facts.js";

// The engagement projector (feature 010, research R-13; spec FR-010 to FR-013a). It reads the outbox from a
// stored cursor, maps each source event to one engagement event (through the owning module's public index or a
// port), and inserts with INSERT OR IGNORE on (source_type, source_ref, kind), so a record reported again is not
// duplicated. No-shows emit no event in feature 007: they are read through the `WorkshopFacts` port since the
// last run. The backfill is the same projector from the start of the outbox. Identifiers only.

export const PROJECT_QUEUE = "engagement.project";
const OUTBOX_CURSOR = "outbox";
const NO_SHOW_CURSOR = "no_show";
const EPOCH = "1970-01-01T00:00:00.000Z";
const BATCH = 500;

type Mapped = { accountId: string | null; contactId: string | null; kind: EngagementKind } | null;
type Mapper = (tx: Tx, p: Record<string, unknown>, ports: EngagementPorts) => Mapped;

const REQUEST_KIND: Record<string, EngagementKind> = {
  download: "form_submitted",
  working_session: "session_requested",
  intake: "intake_submitted",
};
const workshop =
  (kind: EngagementKind): Mapper =>
  (tx, p, ports) => {
    const w = ports.workshops.of(tx, String(p["workshop_id"]));
    return w ? { accountId: w.accountId, contactId: w.contactId, kind } : null;
  };
const qualification =
  (kind: EngagementKind): Mapper =>
  (tx, p, ports) => {
    const q = ports.qualifications.of(tx, String(p["qualification_id"]));
    return q ? { accountId: q.accountId, contactId: null, kind } : null;
  };

const MAPPERS: Record<string, Mapper> = {
  "offer.requested": (tx, p) => {
    const r = requestFacts(tx, String(p["request_id"]));
    const kind = REQUEST_KIND[String(p["kind"])];
    return r && kind ? { accountId: r.accountId, contactId: r.contactId, kind } : null;
  },
  "lead_magnet.downloaded": (tx, p) => {
    const r = requestFacts(tx, String(p["request_id"]));
    return r ? { accountId: r.accountId, contactId: r.contactId, kind: "downloaded" } : null;
  },
  "workshop.requested": workshop("session_requested"),
  "workshop.booked": workshop("booked"),
  "workshop.held": workshop("attended"),
  "problem.validated": qualification("pain_confirmed"),
  "economic_buyer.identified": qualification("owner_identified"),
  "funding_path.confirmed": qualification("funding_confirmed"),
  "message.sent": (tx, p) => {
    const m = recipientOfMessage(tx, String(p["message_id"]));
    return m ? { accountId: m.accountId, contactId: m.contactId, kind: "sent" } : null;
  },
  "signal.reviewed": (tx, p) => {
    if (p["decision"] !== "approve" || p["review_status"] !== "approved") return null;
    const s = signalsByIds(tx, [String(p["signal_id"])], new Date())[0];
    return s ? { accountId: s.accountId, contactId: null, kind: "signal_approved" } : null;
  },
};
export const PROJECTED_EVENT_TYPES = Object.keys(MAPPERS);

interface Cursor {
  at: string;
  id: string;
}

export class EngagementProjector {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly ports: EngagementPorts,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private cursor(tx: Tx, name: string): Cursor {
    const r = tx
      .prepare(
        "SELECT last_occurred_at, last_event_id FROM engagement_projection_cursor WHERE name = ?",
      )
      .get(name) as { last_occurred_at: string; last_event_id: string } | undefined;
    return r ? { at: r.last_occurred_at, id: r.last_event_id } : { at: EPOCH, id: "" };
  }

  private save(tx: Tx, name: string, c: Cursor) {
    tx.prepare(
      `INSERT INTO engagement_projection_cursor (name, last_occurred_at, last_event_id, updated_at)
       VALUES (?,?,?,?) ON CONFLICT(name) DO UPDATE SET last_occurred_at = excluded.last_occurred_at,
         last_event_id = excluded.last_event_id, updated_at = excluded.updated_at`,
    ).run(name, c.at, c.id, this.now().toISOString());
  }

  /** The `engagement.project` tick: project every outbox event since the cursor, then new no-shows. */
  run(): { read: number; recorded: number } {
    let read = 0;
    let recorded = 0;
    const types = PROJECTED_EVENT_TYPES.map(() => "?").join(",");
    for (;;) {
      const batch = this.db.transaction((tx) => {
        const c = this.cursor(tx, OUTBOX_CURSOR);
        const rows = tx
          .prepare(
            `SELECT id, type, occurred_at, payload FROM outbox_event
             WHERE (occurred_at > ? OR (occurred_at = ? AND id > ?)) AND type IN (${types})
             ORDER BY occurred_at, id LIMIT ${BATCH}`,
          )
          .all(c.at, c.at, c.id, ...PROJECTED_EVENT_TYPES) as {
          id: string;
          type: string;
          occurred_at: string;
          payload: string;
        }[];
        for (const e of rows) {
          const mapped = MAPPERS[e.type]!(tx, JSON.parse(e.payload), this.ports);
          if (mapped?.accountId) {
            const id = recordEngagement(
              tx,
              {
                accountId: mapped.accountId,
                contactId: mapped.contactId,
                kind: mapped.kind,
                sourceType: "outbox",
                sourceRef: e.id,
                occurredAt: e.occurred_at,
              },
              this.now,
            );
            if (id) recorded++;
          }
        }
        const last = rows[rows.length - 1];
        if (last) this.save(tx, OUTBOX_CURSOR, { at: last.occurred_at, id: last.id });
        return rows.length;
      });
      read += batch;
      if (batch < BATCH) break;
    }
    recorded += this.db.transaction((tx) => {
      const c = this.cursor(tx, NO_SHOW_CURSOR);
      let n = 0;
      let latest = c.at;
      for (const s of this.ports.workshops.noShowsSince(tx, c.at)) {
        const w = this.ports.workshops.of(tx, s.workshopId);
        if (w) {
          const id = recordEngagement(
            tx,
            {
              accountId: w.accountId,
              contactId: w.contactId,
              kind: "missed",
              sourceType: "outbox",
              sourceRef: `no_show:${s.workshopId}`,
              occurredAt: s.at,
            },
            this.now,
          );
          if (id) n++;
        }
        if (s.at > latest) latest = s.at;
      }
      if (latest !== c.at) this.save(tx, NO_SHOW_CURSOR, { at: latest, id: "" });
      return n;
    });
    return { read, recorded };
  }

  /** The backfill: the projector from the start of the outbox. Safe to run again (nothing is duplicated). */
  backfill(): { read: number; recorded: number } {
    this.db.transaction((tx) => {
      tx.prepare("DELETE FROM engagement_projection_cursor").run();
    });
    return this.run();
  }
}
