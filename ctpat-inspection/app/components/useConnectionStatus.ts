import NetInfo from '@react-native-community/netinfo';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { checkConnection, ConnectionStatus } from '../services/ConnectionService';

// While the server cannot be reached, look again this often (it may be waking up).
const RECHECK_EVERY_MS = 30 * 1000;

/**
 * The connection status for a screen: checked when the screen opens, when the device's
 * connection changes, and every 30 seconds while not online. `recheck` checks right away.
 */
export default function useConnectionStatus() {
  const [status, setStatus] = useState<ConnectionStatus | 'checking'>('checking');
  const latest = useRef(0);
  const focused = useRef(false);

  /** `quietly`: keep showing the last status while checking (for the background re-checks). */
  const recheck = useCallback(async (quietly = false) => {
    const run = ++latest.current;
    if (!quietly) setStatus('checking');
    const result = await checkConnection();
    // Only the newest check may set the status; an older, slower one must not overwrite it.
    if (run === latest.current) setStatus(result);
  }, []);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      recheck();
      // Wifi or mobile data switched on or off.
      let previous: boolean | null = null;
      const stop = NetInfo.addEventListener((state) => {
        const connected = state.isConnected !== false;
        if (previous !== null && connected !== previous) recheck();
        previous = connected;
      });
      // In Chrome, NetInfo does not notice the browser simply going on- or offline.
      const onChange = () => recheck();
      const win = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;
      win?.addEventListener('online', onChange);
      win?.addEventListener('offline', onChange);
      return () => {
        focused.current = false;
        stop();
        win?.removeEventListener('online', onChange);
        win?.removeEventListener('offline', onChange);
      };
    }, [recheck])
  );

  useEffect(() => {
    if (status === 'online' || status === 'checking') return;
    // An interval, not a timeout: a re-check with the same answer does not change `status`,
    // so this effect would not run again to schedule the next one.
    const timer = setInterval(() => focused.current && recheck(true), RECHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [status, recheck]);

  return { status, recheck: () => recheck() };
}
