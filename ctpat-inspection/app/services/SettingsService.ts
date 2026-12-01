/**
 * The app's settings, kept on the device. Every screen reads them through here, so a change
 * made on the Settings screen reaches the inspection screen and the sending messages at once.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface AppSettings {
  /** Who gets the report email unless the inspector types another address. */
  ctpatReceiverEmail: string;
  /** Pre-fills the "Print Name" style fields of a new inspection. */
  inspectorName: string;
  /** Sent with each inspection; shown in the report email and the history. */
  companyName: string;
  /** In-app messages when an inspection is sent or the signal returns. */
  notificationsEnabled: boolean;
  /** Advanced: a different server, for testing. Empty means the built-in one. */
  backendUrl: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  ctpatReceiverEmail: '',
  inspectorName: '',
  companyName: '',
  notificationsEnabled: true,
  backendUrl: '',
};

// The same key as before, so settings saved by older versions carry over.
const STORAGE_KEY = 'ctpat_app_settings';

type Listener = (settings: AppSettings) => void;

class SettingsService {
  private current: AppSettings | null = null;
  private listeners = new Set<Listener>();

  async load(): Promise<AppSettings> {
    if (this.current) return this.current;
    let saved: Partial<AppSettings> = {};
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (error) {
      console.error('Could not read the settings:', error);
    }
    // Only known settings, each of the right type: older versions stored a few others.
    const merged = { ...DEFAULT_SETTINGS };
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
      if (typeof saved[key] === typeof DEFAULT_SETTINGS[key]) (merged as any)[key] = saved[key];
    }
    this.current = merged;
    return merged;
  }

  /** Saves some settings, keeping the others. Throws if the device cannot store them. */
  async update(change: Partial<AppSettings>): Promise<AppSettings> {
    const next = { ...(await this.load()), ...change };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    this.current = next;
    this.listeners.forEach((listener) => listener(next));
    return next;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Forgets the cached copy, after all app data was cleared. */
  reset(): void {
    this.current = null;
  }
}

export default new SettingsService();
