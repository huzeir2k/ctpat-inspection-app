import NetInfo from '@react-native-community/netinfo';
import ApiService from './ApiService';

/**
 * online:             the server answered.
 * no_internet:        the device has no connection at all (no wifi, no mobile data).
 * server_unreachable: the device is connected, but the server did not answer: it may be
 *                     waking up, down, or blocked (for example by a browser setting).
 * Either way inspections are kept on the device and sent later; only the message differs.
 */
export type ConnectionStatus = 'online' | 'no_internet' | 'server_unreachable';

/** Checks the device's own connection first, then whether the server answers. */
export const checkConnection = async (): Promise<ConnectionStatus> => {
  // refresh(), not fetch(): fetch() can return a cached answer from before the signal changed.
  const network = await NetInfo.refresh().catch(() => null);
  if (network?.isConnected === false) return 'no_internet';
  return (await ApiService.healthCheck()) ? 'online' : 'server_unreachable';
};
