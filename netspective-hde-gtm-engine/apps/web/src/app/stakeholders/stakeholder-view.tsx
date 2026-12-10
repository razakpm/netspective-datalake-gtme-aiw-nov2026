"use client";
import { useCallback, useEffect, useState } from "react";
import { DataTable, type DataColumn } from "../../components/data/data-table.js";
import { EvidenceBadge } from "../../components/evidence/evidence-badge.js";
import { FormError, errorProps } from "../../components/shell/FormError.js";
import { MutatingAction } from "../../components/shell/MutatingAction.js";
import { PageShell } from "../../components/shell/PageShell.js";
import { Button } from "../../components/ui/button.js";
import { Label } from "../../components/ui/label.js";
import { Input } from "../../components/ui/input.js";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import type { EvidenceDisplay } from "../../lib/evidence-status.js";
import {
  EVIDENCE_TOPICS,
  ROLES,
  browserStakeholdersApi,
  type Contact,
  type Relationship,
  type Role,
  type StakeholdersApi,
} from "../../lib/stakeholders-api.js";

// The Stakeholder workspace (feature 013, FR-001/FR-011): the people at an account with their inferred and
// confirmed roles and authority status. An inferred role is never shown as buyer-confirmed; only a confirmed
// authority status is.
const words = (s: string) => s.replaceAll("_", " ");

export function roleDisplay(r: Relationship): EvidenceDisplay {
  if (r.authorityStatus === "confirmed" && r.roleConfirmed)
    return { label: "Buyer-confirmed", qualifier: undefined };
  if (r.roleInferred) return { label: "Unconfirmed", qualifier: "derived interpretation" };
  return { label: "Unconfirmed", qualifier: "no status stored" };
}

interface Row {
  rel: Relationship;
  person: string;
  suppressed: boolean;
}

type RecordAction = "suppress" | "end" | "erase";
const ACTION_COPY: Record<RecordAction, { title: string; button: string; hint: string }> = {
  suppress: {
    title: "Do not contact",
    button: "Record suppression",
    hint: "Takes effect at once for every feature. Only an administrator can lift it.",
  },
  end: {
    title: "End relationship",
    button: "End relationship",
    hint: "Records that this person left the organisation. The history is kept.",
  },
  erase: {
    title: "Erase contact",
    button: "Erase personal details",
    hint: "Removes name, title, email and profile. A marker blocks any later import of the same email.",
  },
};

export function StakeholderView({
  accountId,
  permissions,
  api = browserStakeholdersApi,
}: {
  accountId?: string;
  permissions: readonly string[];
  api?: StakeholdersApi;
}) {
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [recording, setRecording] = useState<Row | null>(null);
  const [recordAction, setRecordAction] = useState<{ row: Row; kind: RecordAction } | null>(null);
  const [message, setMessage] = useState<string | undefined>();

  const load = useCallback(() => {
    let current = true;
    api
      .list(accountId)
      .then((r) => current && (setContacts(r.items), setError(null)))
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, accountId]);
  useEffect(() => load(), [load]);

  const rows: Row[] = (contacts ?? []).flatMap((c) =>
    c.relationships
      .filter((r) => !r.endedAt && (!accountId || r.accountId === accountId))
      .map((rel) => ({
        rel,
        person: c.erased ? "Erased contact" : (c.fullName ?? "Name not recorded"),
        suppressed: c.suppressed,
      })),
  );

  const canEdit = permissions.includes("stakeholders.edit");
  const canRecord = permissions.includes("evidence.record");
  // FR-041 lets any signed-in person suppress; the screen offers it to people who work with contacts.
  const canSuppress = canEdit || permissions.includes("contacts.edit");
  const canEnd = permissions.includes("contacts.edit");
  const canErase = permissions.includes("contacts.erase");
  const columns: DataColumn<Row>[] = [
    {
      id: "person",
      header: "Person",
      accessor: (r) => r.person,
      sortable: true,
      filterable: true,
      cell: (r) => (
        <>
          {r.person}
          {r.suppressed ? <span className="text-text-muted"> (suppressed: no contact)</span> : null}
        </>
      ),
    },
    { id: "title", header: "Title", accessor: (r) => r.rel.titleStated, sortable: true },
    {
      id: "inferred",
      header: "Inferred role",
      accessor: (r) => (r.rel.roleInferred ? words(r.rel.roleInferred) : "none"),
    },
    {
      id: "confirmed",
      header: "Confirmed role",
      accessor: (r) => (r.rel.roleConfirmed ? words(r.rel.roleConfirmed) : "none"),
    },
    {
      id: "status",
      header: "Authority",
      accessor: (r) => r.rel.authorityStatus,
      cell: (r) => <EvidenceBadge display={roleDisplay(r.rel)} />,
    },
    ...(canEdit || canRecord || canSuppress || canEnd || canErase
      ? [
          {
            id: "actions",
            header: "Actions",
            accessor: () => "",
            cell: (r: Row) => (
              <span className="flex gap-2">
                <MutatingAction permission="stakeholders.edit" permissions={permissions}>
                  <Button
                    aria-label={`Confirm role for ${r.person}`}
                    onClick={() => setEditing(r)}
                    data-mutates="true"
                  >
                    Confirm role
                  </Button>
                </MutatingAction>
                <MutatingAction permission="evidence.record" permissions={permissions}>
                  <Button
                    aria-label={`Record evidence for ${r.person}`}
                    onClick={() => setRecording(r)}
                    data-mutates="true"
                  >
                    Record evidence
                  </Button>
                </MutatingAction>
                {canSuppress && !r.suppressed ? (
                  <Button
                    aria-label={`Do not contact ${r.person}`}
                    onClick={() => setRecordAction({ row: r, kind: "suppress" })}
                    data-mutates="true"
                  >
                    Do not contact
                  </Button>
                ) : null}
                <MutatingAction permission="contacts.edit" permissions={permissions}>
                  <Button
                    aria-label={`End relationship for ${r.person}`}
                    onClick={() => setRecordAction({ row: r, kind: "end" })}
                    data-mutates="true"
                  >
                    End relationship
                  </Button>
                </MutatingAction>
                <MutatingAction permission="contacts.erase" permissions={permissions}>
                  <Button
                    aria-label={`Erase ${r.person}`}
                    onClick={() => setRecordAction({ row: r, kind: "erase" })}
                    data-mutates="true"
                  >
                    Erase
                  </Button>
                </MutatingAction>
              </span>
            ),
          } satisfies DataColumn<Row>,
        ]
      : []),
  ];

  return (
    <PageShell
      title="Stakeholders"
      purpose="Who the people are, what role we think they have, and what is confirmed."
    >
      {message ? <p role="status">{message}</p> : null}
      {!accountId && permissions.includes("contacts.import") ? (
        <p>
          <a href="/contacts/import" className="underline">
            Import contacts
          </a>
        </p>
      ) : null}
      {error ? (
        <DataTable
          caption="Stakeholders"
          columns={columns}
          rows={[]}
          rowKey={() => ""}
          emptyWhat="stakeholders"
          state="error"
        />
      ) : null}
      {!error && contacts === null ? <p role="status">Loading stakeholders</p> : null}
      {!error && contacts !== null ? (
        <DataTable
          caption="Stakeholders"
          columns={columns}
          rows={rows}
          rowKey={(r) => r.rel.id}
          emptyWhat="stakeholders"
        />
      ) : null}
      {editing ? (
        <ConfirmRole
          row={editing}
          api={api}
          onDone={(m) => {
            setEditing(null);
            setMessage(m);
            load();
          }}
          onCancel={() => setEditing(null)}
        />
      ) : null}
      {recordAction ? (
        <ReasonAction
          row={recordAction.row}
          kind={recordAction.kind}
          api={api}
          onDone={(m) => {
            setRecordAction(null);
            setMessage(m);
            load();
          }}
          onCancel={() => setRecordAction(null)}
        />
      ) : null}
      {recording ? (
        <RecordEvidence
          row={recording}
          api={api}
          onDone={(m) => {
            setRecording(null);
            setMessage(m);
          }}
          onCancel={() => setRecording(null)}
        />
      ) : null}
    </PageShell>
  );
}

function ConfirmRole({
  row,
  api,
  onDone,
  onCancel,
}: {
  row: Row;
  api: StakeholdersApi;
  onDone: (m: string) => void;
  onCancel: () => void;
}) {
  const [role, setRole] = useState<Role>(row.rel.roleInferred ?? "unknown");
  const [error, setError] = useState<string | undefined>();
  async function save() {
    try {
      await api.setRoles(row.rel.id, {
        roleConfirmed: role,
        // Authority is only confirmed on linked evidence; the API refuses it otherwise.
        ...(row.rel.evidenceIds?.length
          ? { authorityStatus: "confirmed" as const, evidenceIds: row.rel.evidenceIds }
          : {}),
      });
      onDone(`Role confirmed for ${row.person}.`);
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  }
  return (
    <section
      aria-label={`Confirm role for ${row.person}`}
      className="rounded border border-border p-3"
    >
      <h2 className="font-semibold">Confirm role for {row.person}</h2>
      <Label htmlFor="role">Role</Label>
      <select
        id="role"
        {...errorProps("role", error)}
        value={role}
        onChange={(e) => setRole(e.target.value as Role)}
        className="block min-h-6 rounded-md border border-border-strong px-2 py-1.5"
      >
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {words(r)}
          </option>
        ))}
      </select>
      <p className="text-sm text-text-muted">
        Confirming an economic buyer needs buyer-confirmed evidence linked first.
      </p>
      <FormError fieldId="role" message={error} />
      <Button variant="primary" onClick={() => void save()} data-mutates="true">
        Save role
      </Button>
      <Button onClick={onCancel}>Cancel</Button>
    </section>
  );
}

function RecordEvidence({
  row,
  api,
  onDone,
  onCancel,
}: {
  row: Row;
  api: StakeholdersApi;
  onDone: (m: string) => void;
  onCancel: () => void;
}) {
  const [topic, setTopic] = useState<(typeof EVIDENCE_TOPICS)[number]>("other");
  const [what, setWhat] = useState("");
  const [whereRef, setWhereRef] = useState("");
  const [status, setStatus] = useState<"observed" | "buyer_confirmed">("observed");
  const [error, setError] = useState<string | undefined>();
  async function save() {
    if (what.trim().length < 3) return setError("Say what was seen, in at least 3 characters.");
    try {
      const saved = await api.recordEvidence({
        accountId: row.rel.accountId,
        contactId: row.rel.contactId,
        topic,
        what: what.trim(),
        whereRef: whereRef.trim(),
        observedAt: new Date().toISOString(),
        status,
      });
      // Link it to this person's relationship so it can support a later confirmation.
      await api.setRoles(row.rel.id, { evidenceIds: [...(row.rel.evidenceIds ?? []), saved.id] });
      onDone("Evidence recorded.");
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  }
  return (
    <section
      aria-label={`Record evidence for ${row.person}`}
      className="rounded border border-border p-3"
    >
      <h2 className="font-semibold">Record evidence for {row.person}</h2>
      <p className="text-sm text-text-muted">
        Use a short note and a source reference. Do not paste patient information.
      </p>
      <Label htmlFor="ev-topic">Topic</Label>
      <select
        id="ev-topic"
        value={topic}
        onChange={(e) => setTopic(e.target.value as typeof topic)}
        className="block min-h-6 rounded-md border border-border-strong px-2 py-1.5"
      >
        {EVIDENCE_TOPICS.map((t) => (
          <option key={t} value={t}>
            {words(t)}
          </option>
        ))}
      </select>
      <Label htmlFor="ev-what">What was seen</Label>
      <Input
        id="ev-what"
        {...errorProps("ev-what", error)}
        value={what}
        maxLength={500}
        onChange={(e) => setWhat(e.target.value)}
      />
      <Label htmlFor="ev-where">Where (a reference)</Label>
      <Input
        id="ev-where"
        value={whereRef}
        maxLength={500}
        onChange={(e) => setWhereRef(e.target.value)}
      />
      <Label htmlFor="ev-status">Status</Label>
      <select
        id="ev-status"
        value={status}
        onChange={(e) => setStatus(e.target.value as typeof status)}
        className="block min-h-6 rounded-md border border-border-strong px-2 py-1.5"
      >
        <option value="observed">Observed</option>
        <option value="buyer_confirmed">Buyer-confirmed</option>
      </select>
      <FormError fieldId="ev-what" message={error} />
      <Button variant="primary" onClick={() => void save()} data-mutates="true">
        Save evidence
      </Button>
      <Button onClick={onCancel}>Cancel</Button>
    </section>
  );
}

function ReasonAction({
  row,
  kind,
  api,
  onDone,
  onCancel,
}: {
  row: Row;
  kind: RecordAction;
  api: StakeholdersApi;
  onDone: (m: string) => void;
  onCancel: () => void;
}) {
  const copy = ACTION_COPY[kind];
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  async function save() {
    if (reason.trim().length < 3) return setError("Give a reason of at least 3 characters.");
    try {
      if (kind === "suppress") await api.suppress?.(row.rel.contactId, reason.trim());
      if (kind === "end")
        await api.endRelationship?.(
          row.rel.id,
          new Date().toISOString().slice(0, 10),
          reason.trim(),
        );
      if (kind === "erase") await api.erase?.(row.rel.contactId, reason.trim());
      onDone(`${copy.title}: recorded.`);
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  }
  return (
    <section
      aria-label={`${copy.title} for ${row.person}`}
      className="rounded border border-border p-3"
    >
      <h2 className="font-semibold">
        {copy.title}: {row.person}
      </h2>
      <p className="text-sm text-text-muted">{copy.hint}</p>
      <Label htmlFor="action-reason">Reason</Label>
      <Input
        id="action-reason"
        {...errorProps("action-reason", error)}
        value={reason}
        maxLength={500}
        onChange={(e) => setReason(e.target.value)}
      />
      <FormError fieldId="action-reason" message={error} />
      <Button variant="primary" onClick={() => void save()} data-mutates="true">
        {copy.button}
      </Button>
      <Button onClick={onCancel}>Cancel</Button>
    </section>
  );
}
