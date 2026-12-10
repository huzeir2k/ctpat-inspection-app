import { Alert, AlertButton, AlertOptions, Platform } from 'react-native';

/**
 * On the web, React Native's Alert.alert does nothing at all (react-native-web leaves it
 * empty), so every message, error and confirmation in the app was silently dropped: pressing
 * Submit with a field missing looked like nothing happened. installWebAlert() replaces it on
 * the web with an in-app dialog (components/AlertHost.tsx), so the existing Alert.alert calls
 * work unchanged, buttons and callbacks included. Phones keep their native alerts.
 */

export interface AlertRequest {
  id: number;
  title: string;
  message?: string;
  buttons: AlertButton[];
  options?: AlertOptions;
}

type Listener = (current: AlertRequest | null) => void;

let queue: AlertRequest[] = [];
let nextId = 1;
const listeners = new Set<Listener>();

const notify = () => listeners.forEach((listener) => listener(queue[0] ?? null));

/** Adds a dialog; it shows once the ones before it are closed (like native alerts). */
export const showAlert = (title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions): void => {
  queue = [...queue, { id: nextId++, title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }], options }];
  notify();
};

/** Closes a dialog, then runs the chosen button's action (or the dismiss handler). */
export const closeAlert = (id: number, button?: AlertButton): void => {
  const request = queue.find((item) => item.id === id);
  if (!request) return;
  queue = queue.filter((item) => item.id !== id);
  notify();
  if (button) button.onPress?.();
  else request.options?.onDismiss?.();
};

/** The dialog to show now, and every change to it. Returns the unsubscribe function. */
export const subscribeAlerts = (listener: Listener): (() => void) => {
  listeners.add(listener);
  listener(queue[0] ?? null);
  return () => {
    listeners.delete(listener);
  };
};

export const installWebAlert = (): void => {
  if (Platform.OS !== 'web') return;
  Alert.alert = showAlert;
};
