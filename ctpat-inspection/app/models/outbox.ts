/**
 * The outbox: inspections submitted on this device that have not fully reached the server yet.
 *
 * This file holds only the rules (what to send next, when to retry, when to give up). Storage,
 * network detection and the sign-in token live in services/OutboxService.ts. Keep this file free
 * of imports so it can be unit-tested on its own (e2e/unit/outbox.test.js).
 */

/** What the history list needs to show an inspection that has not been sent yet. */
export interface OutboxSummary {
  formId: string;
  freightBillNumber?: string;
  printName?: string;
  date?: string;
  time?: string;
}

/**
 * pending: will be sent automatically.
 * needs_attention: the server refused it, so retrying the same data would fail again.
 */
export type OutboxStatus = 'pending' | 'needs_attention';

export interface OutboxItem {
  /** Also sent as the Idempotency-Key, so the server never saves this inspection twice. */
  id: string;
  /** The account that submitted it. Items are only ever sent with that account's sign-in. */
  userId: string;
  submission: object;
  recipientEmail: string;
  summary: OutboxSummary;
  queuedAt: string;
  status: OutboxStatus;
  /** Set once the server has saved the inspection; after that only the email is left. */
  inspectionId?: string;
  summaryId?: string;
  /** Server-side email failures so far (lost connections and rate limits are not counted). */
  emailAttempts: number;
  lastError?: string;
  lastAttemptAt?: string;
  /** Who the email came from: the user's own connected mailbox, or the app's account. */
  emailedAs?: 'user' | 'app';
  /** The sending address when it was the user's own mailbox. */
  emailedFrom?: string;
  /** The user's mailbox connection stopped working, so the app's account sent it instead. */
  connectionProblem?: boolean;
}

type ApiResult =
  | { success: true; data: any }
  | { success: false; error: { message: string; statusCode: number } };

/** The two backend calls the outbox makes. ApiService provides them. */
export interface OutboxApi {
  createInspection(submission: object, idempotencyKey: string): Promise<ApiResult>;
  sendInspectionEmail(inspectionId: string, recipientEmail: string): Promise<ApiResult>;
}

/**
 * sent: nothing left to do.
 * retry: no connection, server down or busy - try again later, unchanged.
 * signed_out: the sign-in is no longer accepted - wait until the user signs in again.
 * rejected: the server refused the data - a person has to look at it.
 */
export type SendResult = 'sent' | 'retry' | 'signed_out' | 'rejected';

/** After this many server-side email failures, stop and let the user decide. */
export const MAX_EMAIL_ATTEMPTS = 5;

/** statusCode 0 is what ApiService reports when the request never got an answer. */
export const classifyFailure = (statusCode: number): Exclude<SendResult, 'sent'> => {
  if (statusCode === 401) return 'signed_out';
  if (statusCode === 0 || statusCode === 408 || statusCode === 429 || statusCode >= 500) return 'retry';
  return 'rejected';
};

/** A random id; also the Idempotency-Key. Generated once, when the inspection is queued. */
export const newOutboxId = (now: Date = new Date()): string =>
  `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * Moves one item as far as it can go: save the inspection, then email it.
 * Never throws for a failed request; the returned item records what happened.
 */
export const sendItem = async (
  queued: OutboxItem,
  api: OutboxApi,
  now: Date = new Date()
): Promise<{ item: OutboxItem; result: SendResult }> => {
  let item: OutboxItem = { ...queued, lastAttemptAt: now.toISOString() };

  if (!item.inspectionId) {
    const response = await api.createInspection(item.submission, item.id);
    if (!response.success) {
      const result = classifyFailure(response.error.statusCode);
      const status: OutboxStatus = result === 'rejected' ? 'needs_attention' : item.status;
      return { item: { ...item, status, lastError: response.error.message }, result };
    }
    item = {
      ...item,
      inspectionId: response.data.inspectionId,
      summaryId: response.data.summaryId,
      lastError: undefined,
    };
  }

  if (item.recipientEmail) {
    const response = await api.sendInspectionEmail(item.inspectionId!, item.recipientEmail);
    if (!response.success) {
      const { statusCode, message } = response.error;
      const result = classifyFailure(statusCode);
      const emailAttempts = statusCode >= 500 ? item.emailAttempts + 1 : item.emailAttempts;
      const lastError = `Saved, but the email was not sent: ${message}`;
      if (result === 'rejected' || emailAttempts >= MAX_EMAIL_ATTEMPTS) {
        return { item: { ...item, emailAttempts, lastError, status: 'needs_attention' }, result: 'rejected' };
      }
      return { item: { ...item, emailAttempts, lastError }, result };
    }
    // Older servers answer without these fields; then nothing is shown about the sender.
    const sent = response.data ?? {};
    item = {
      ...item,
      ...(sent.sentAs === 'user' || sent.sentAs === 'app' ? { emailedAs: sent.sentAs } : {}),
      ...(typeof sent.from === 'string' ? { emailedFrom: sent.from } : {}),
      ...(sent.connectionProblem === true ? { connectionProblem: true } : {}),
    };
  }

  return { item: { ...item, lastError: undefined }, result: 'sent' };
};
