import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import * as FileSystem from 'expo-file-system/legacy';
import { AppState, Platform } from 'react-native';
import { newOutboxId, OutboxItem, OutboxSummary, releaseSavedItems, sendItem } from '../models/outbox';
import ApiService from './ApiService';
import StorageService from './StorageService';
import SupabaseAuthService from './SupabaseAuthService';

/**
 * Keeps submitted inspections on the device until the server has them, and sends them as soon
 * as there is a connection. A submission is written here BEFORE anything is sent, so losing
 * signal, closing the app or the server being asleep never loses an inspection.
 *
 * Sending is tried: right after a submit, when the connection comes back, when the app is
 * opened or brought to the front, and every minute while the app is open with items waiting.
 * Phones do not let the app send while it is fully closed.
 */

// Signatures are stored as base64 images inside each submission, so the queue can be large.
// On phones it lives in a file (AsyncStorage on Android is limited to about 6 MB in total).
const FILE = `${FileSystem.documentDirectory}ctpat-outbox.json`;
const TEMP_FILE = `${FileSystem.documentDirectory}ctpat-outbox.tmp.json`;
const WEB_KEY = 'ctpat_outbox';
const RETRY_EVERY_MS = 60 * 1000;

const isWeb = Platform.OS === 'web';

// Only "is there a network at all" is needed. Without this, NetInfo regularly contacts a
// Google address to test the connection; a failed send already tells us that.
NetInfo.configure({ reachabilityShouldRun: () => false });

const readStored = async (): Promise<OutboxItem[]> => {
  if (isWeb) {
    const data = await AsyncStorage.getItem(WEB_KEY);
    return data ? JSON.parse(data) : [];
  }
  // The temp file only survives if the app stopped halfway through a save.
  for (const path of [FILE, TEMP_FILE]) {
    const info = await FileSystem.getInfoAsync(path);
    if (info.exists) return JSON.parse(await FileSystem.readAsStringAsync(path));
  }
  return [];
};

/** Writes the whole queue: to a temp file first, so a crash mid-write cannot corrupt it. */
const writeStored = async (items: OutboxItem[]): Promise<void> => {
  const data = JSON.stringify(items);
  if (isWeb) {
    await AsyncStorage.setItem(WEB_KEY, data);
    return;
  }
  await FileSystem.writeAsStringAsync(TEMP_FILE, data);
  await FileSystem.deleteAsync(FILE, { idempotent: true });
  await FileSystem.moveAsync({ from: TEMP_FILE, to: FILE });
};

type Listener = (items: OutboxItem[]) => void;

/**
 * What happened while sending, for the in-app messages:
 * back_online: there was no signal (or no server) before; now the waiting items are being sent.
 * sent: an item reached the server, and its email went out if it had one.
 * needs_attention: an item stopped and needs the user (see History).
 */
export type OutboxEvent =
  | { type: 'back_online'; count: number }
  | { type: 'sent'; item: OutboxItem }
  | { type: 'needs_attention'; item: OutboxItem };
type EventListener = (event: OutboxEvent) => void;

export interface SentInspection {
  inspectionId: string;
  summaryId: string;
  emailedAs?: 'user' | 'app';
  emailedFrom?: string;
  connectionProblem?: boolean;
}

class OutboxService {
  private items: OutboxItem[] | null = null;
  private loading: Promise<OutboxItem[]> | null = null;
  private saving: Promise<void> = Promise.resolve();
  private listeners = new Set<Listener>();
  private flushing: Promise<void> | null = null;
  private flushAgain = false;
  // Items sent during this app session, so the submit screen can show the result.
  private sent = new Map<string, SentInspection>();
  private eventListeners = new Set<EventListener>();
  // True after a send found no signal or no server, until one gets through.
  private waitingForSignal = false;
  // Items whose result the submit screen is showing itself, so no second message appears.
  private reportedElsewhere = new Set<string>();

  /** The queue, read from storage once and then kept in memory. */
  async getItems(): Promise<OutboxItem[]> {
    if (this.items) return this.items;
    this.loading ??= readStored()
      .catch((error) => {
        console.error('Could not read the outbox:', error);
        return [];
      })
      .then((items) => (this.items ??= releaseSavedItems(items)));
    return this.loading;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    this.getItems().then(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Listens to sends finishing, the signal returning and items needing attention. */
  onEvent(listener: EventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  private emit(event: OutboxEvent): void {
    if (event.type !== 'back_online' && this.reportedElsewhere.has(event.item.id)) return;
    this.eventListeners.forEach((listener) => {
      try {
        listener(event);
      } catch (error) {
        console.error('Outbox event listener failed:', error);
      }
    });
  }

  /**
   * Changes the queue in memory and saves it. Saves run one after another in order, so a
   * submit during a send can never be overwritten by an older copy.
   */
  private async update(change: (items: OutboxItem[]) => OutboxItem[]): Promise<void> {
    const next = change(await this.getItems());
    this.items = next;
    this.listeners.forEach((listener) => listener(next));
    const save = this.saving.then(() => writeStored(next));
    this.saving = save.catch((error) => console.error('Could not save the outbox:', error));
    return save;
  }

  /**
   * Stores a finished inspection on the device. Once this resolves, the inspection is safe
   * even with no signal; call flush() to try sending it. Throws if the device cannot store it.
   */
  async enqueue(entry: { submission: object; recipientEmail: string; summary: OutboxSummary }): Promise<OutboxItem> {
    const session = await SupabaseAuthService.getSession();
    if (!session) throw new Error('You are signed out. Please sign in again.');

    const item: OutboxItem = {
      ...entry,
      id: newOutboxId(),
      userId: session.user.id,
      queuedAt: new Date().toISOString(),
      status: 'pending',
      emailAttempts: 0,
    };
    await this.update((items) => [...items, item]);
    return item;
  }

  /** The item if it is still waiting, or undefined if it was sent or removed. */
  async get(id: string): Promise<OutboxItem | undefined> {
    return (await this.getItems()).find((item) => item.id === id);
  }

  /** Where a sent item ended up on the server (only for items sent since the app started). */
  getSent(id: string): SentInspection | undefined {
    return this.sent.get(id);
  }

  /**
   * Sends every pending item of the signed-in account, oldest first. Safe to call often:
   * if a send is already running, it runs once more when it finishes instead of twice at once.
   */
  flush(options: { reportingOn?: string } = {}): Promise<void> {
    // The submit screen tells the inspector itself how its own inspection went.
    const { reportingOn } = options;
    if (reportingOn) {
      this.reportedElsewhere.add(reportingOn);
      const done = this.flush();
      return done.finally(() => this.reportedElsewhere.delete(reportingOn));
    }
    if (this.flushing) {
      this.flushAgain = true;
      return this.flushing;
    }
    this.flushing = (async () => {
      try {
        do {
          this.flushAgain = false;
          await this.sendPending();
        } while (this.flushAgain);
      } catch (error) {
        console.error('Outbox send failed:', error);
      } finally {
        this.flushing = null;
      }
    })();
    return this.flushing;
  }

  private async sendPending(): Promise<void> {
    if (!(await this.getItems()).some((item) => item.status === 'pending')) return;

    // refresh(), not fetch(): fetch() can return a cached answer from before the signal changed.
    const network = await NetInfo.refresh();
    if (network.isConnected === false) {
      this.waitingForSignal = true;
      return;
    }

    // Reading the session renews the sign-in token if it expired while the phone was offline.
    const session = await SupabaseAuthService.getSession();
    if (!session) return; // Signed out: keep everything until someone signs in.
    ApiService.setToken(session.access_token);

    const mine = (await this.getItems()).filter(
      (item) => item.status === 'pending' && item.userId === session.user.id
    );
    const announced = mine.filter((item) => !this.reportedElsewhere.has(item.id));
    if (this.waitingForSignal && announced.length > 0) this.emit({ type: 'back_online', count: announced.length });

    for (const queued of mine) {
      const { item, result } = await sendItem(queued, ApiService);

      if (result === 'sent') {
        this.waitingForSignal = false;
        await this.finish(item);
        this.emit({ type: 'sent', item });
        continue;
      }

      await this.update((items) => items.map((existing) => (existing.id === item.id ? item : existing)));
      if (result === 'rejected') {
        this.waitingForSignal = false;
        this.emit({ type: 'needs_attention', item });
      }
      // Offline, server down or sign-in refused: the next items would fail the same way.
      if (result === 'retry') this.waitingForSignal = true;
      if (result === 'retry' || result === 'signed_out') return;
    }
  }

  /** Moves a saved inspection from the outbox to the local history. */
  private async finish(item: OutboxItem): Promise<void> {
    this.sent.set(item.id, {
      inspectionId: item.inspectionId!,
      summaryId: item.summaryId!,
      emailedAs: item.emailedAs,
      emailedFrom: item.emailedFrom,
      connectionProblem: item.connectionProblem,
    });
    // The local history is only a convenience (the server has the record), so a failure here
    // must not keep the item in the outbox, where it would be emailed again.
    await StorageService.addToHistory({
      id: item.inspectionId!,
      formId: item.summary.formId,
      summaryId: item.summaryId!,
      freightBillNumber: item.summary.freightBillNumber,
      printName: item.summary.printName,
      companyName: (item.submission as { companyName?: string }).companyName,
      date: item.summary.date,
      time: item.summary.time,
      completedAt: new Date().toISOString(),
    }).catch((error) => console.warn('Could not add to local history:', error));
    await this.update((items) => items.filter((existing) => existing.id !== item.id));
  }

  /** Puts an item that needed attention back in line, with a fresh set of email attempts. */
  async retry(id: string): Promise<void> {
    await this.update((items) =>
      items.map((item) => (item.id === id ? { ...item, status: 'pending', emailAttempts: 0, lastError: undefined } : item))
    );
    await this.flush();
  }

  /**
   * Takes an item out of the outbox. One the server already saved goes to the history without
   * its email; one the server never saved is deleted for good.
   */
  async remove(id: string): Promise<void> {
    const item = await this.get(id);
    if (!item) return;
    if (item.inspectionId) {
      await this.finish(item);
    } else {
      await this.update((items) => items.filter((existing) => existing.id !== id));
    }
  }

  /**
   * Starts sending automatically: now, when the connection returns, when the app comes to the
   * front, and every minute while items are waiting. Returns a function that stops it.
   */
  start(): () => void {
    let wasConnected: boolean | null = null;
    const stopNetwork = NetInfo.addEventListener((state) => {
      const connected = state.isConnected !== false;
      if (connected && wasConnected !== true) this.flush();
      wasConnected = connected;
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') this.flush();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') this.flush();
    }, RETRY_EVERY_MS);

    // In browsers that have navigator.connection (Chrome), NetInfo only listens to its "change"
    // event, which does not fire when the browser simply goes back online.
    const onOnline = () => this.flush();
    if (isWeb && typeof window !== 'undefined') window.addEventListener('online', onOnline);

    this.flush();

    return () => {
      stopNetwork();
      appState.remove();
      clearInterval(timer);
      if (isWeb && typeof window !== 'undefined') window.removeEventListener('online', onOnline);
    };
  }
}

export default new OutboxService();
