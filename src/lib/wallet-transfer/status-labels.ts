import type { Dict } from "@/lib/i18n/dictionary";
import { ACTIVE_TRANSFER_STATUSES } from "@/lib/wallet-transfer/state-machine";

/** Arabic-first label for a transfer status (fallback: raw status). */
export function transferStatusLabel(t: Dict, status: string): string {
  switch (status) {
    case "pending":
      return t.transfer.statusPending;
    case "awaiting_verification":
      return t.transfer.statusAwaitingVerification;
    case "under_review":
      return t.transfer.statusUnderReviewShort;
    case "processing":
      return t.transfer.statusProcessing;
    case "completed":
      return t.transfer.statusCompleted;
    case "rejected":
      return t.transfer.statusRejected;
    case "cancelled":
      return t.transfer.statusCancelled;
    default:
      return status;
  }
}

/** Badge class per status — kept consistent across list, detail and banner. */
export function transferStatusChip(status: string): string {
  switch (status) {
    case "completed":
      return "badge-green";
    case "rejected":
      return "badge-red";
    case "under_review":
    case "awaiting_verification":
      return "badge-champagne";
    default:
      return "badge-neutral";
  }
}

export function isActiveTransferStatus(status: string): boolean {
  return (ACTIVE_TRANSFER_STATUSES as readonly string[]).includes(status);
}

/** Display label for a wallet source/destination code. */
export function transferWalletLabel(t: Dict, code: string): string {
  switch (code) {
    case "vodafone_cash":
      return t.transfer.walletVodafone;
    case "orange_cash":
      return t.transfer.walletOrange;
    case "etisalat_cash":
      return t.transfer.walletEand;
    case "we_pay":
      return t.transfer.walletWE;
    case "instapay":
      return t.transfer.walletInstaPay;
    case "other_wallet":
      return t.transfer.walletOther;
    default:
      return code;
  }
}
