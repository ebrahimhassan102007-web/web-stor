/**
 * Wallet-transfer order state machine — pure decision logic.
 *
 * The database trigger (`wallet_transfer_orders_guard`) enforces the same
 * forward edges as a backstop; this module is the single application-level
 * authority for *who* may take each edge. Anything not listed here is
 * rejected before a statement is issued, and the UPDATE itself is always
 * conditioned on the expected current status (compare-and-set), so a
 * concurrent transition cannot be overwritten.
 */

export const TRANSFER_STATUSES = [
  "pending",
  "awaiting_verification",
  "under_review",
  "processing",
  "completed",
  "rejected",
  "cancelled",
] as const;

export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

/** Statuss that block creating another transfer for the same user. */
export const ACTIVE_TRANSFER_STATUSES: readonly TransferStatus[] = [
  "pending",
  "awaiting_verification",
  "under_review",
  "processing",
];

export const TERMINAL_TRANSFER_STATUSES: readonly TransferStatus[] = [
  "completed",
  "rejected",
  "cancelled",
];

/**
 * Allowed forward edges (union of every actor). Mirrors the database
 * trigger exactly — a mismatch is a bug the DB test suite catches.
 */
export const TRANSFER_TRANSITIONS: Readonly<
  Record<TransferStatus, readonly TransferStatus[]>
> = {
  pending: ["awaiting_verification", "under_review", "processing", "rejected", "cancelled"],
  awaiting_verification: ["under_review", "processing", "rejected", "cancelled"],
  under_review: ["processing", "rejected", "cancelled"],
  processing: ["completed", "rejected"],
  completed: [],
  rejected: [],
  cancelled: [],
};

export type TransferActorRole = "user" | "admin" | "system";

/**
 * Edges each role may take. Users only ever touch their own pre-review
 * states; `admin`/`system` cover the full review pipeline (driven by the
 * local-only ops CLI or an internal trusted process — never by a request
 * body).
 */
const ROLE_TRANSITIONS: Readonly<Record<TransferActorRole, Readonly<Record<string, readonly TransferStatus[]>>>> = {
  user: {
    pending: ["awaiting_verification", "cancelled"],
    awaiting_verification: ["cancelled"],
  },
  admin: TRANSFER_TRANSITIONS,
  system: TRANSFER_TRANSITIONS,
};

export function isTransferStatus(value: unknown): value is TransferStatus {
  return typeof value === "string" && (TRANSFER_STATUSES as readonly string[]).includes(value);
}

export function isActiveTransferStatus(status: string): boolean {
  return (ACTIVE_TRANSFER_STATUSES as readonly string[]).includes(status);
}

/** Structural validity of an edge, regardless of actor. */
export function isValidTransition(from: TransferStatus, to: TransferStatus): boolean {
  return TRANSFER_TRANSITIONS[from].includes(to);
}

/** Role-aware validity: the edge must exist AND the actor may take it. */
export function canTransition(
  from: TransferStatus,
  to: TransferStatus,
  role: TransferActorRole,
): boolean {
  if (!isValidTransition(from, to)) return false;
  const allowed = ROLE_TRANSITIONS[role][from] ?? [];
  return allowed.includes(to);
}
