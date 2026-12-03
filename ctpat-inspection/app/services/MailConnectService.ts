import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import ApiService, { MailConnectionStatus, MailProvider } from './ApiService';

/**
 * "Send reports from my own email": the user allows the app, once, to send from their Gmail or
 * Outlook mailbox. The sign-in happens in the browser with Google or Microsoft; the server keeps
 * the permission. The app never sees a password or token.
 */

/** How a connection attempt ended, as the server reports it in the return address. */
export type ConnectOutcome =
  | 'connected'
  | 'mismatch'
  | 'no_permission'
  | 'needs_admin'
  | 'cancelled'
  | 'error';

const OUTCOMES: ConnectOutcome[] = ['connected', 'mismatch', 'no_permission', 'needs_admin', 'cancelled', 'error'];

export const PROVIDER_NAMES: Record<MailProvider, string> = { google: 'Gmail', microsoft: 'Outlook' };

/** What to tell the user about each outcome. */
export const describeOutcome = (outcome: ConnectOutcome, provider: MailProvider): { title: string; text: string } => {
  const name = PROVIDER_NAMES[provider] ?? 'email';
  switch (outcome) {
    case 'connected':
      return { title: `${name} connected`, text: 'Reports you send now come from your own email address.' };
    case 'mismatch':
      return {
        title: 'Different account',
        text: `Choose the ${name} account with the same address you sign in to this app with.`,
      };
    case 'no_permission':
      return {
        title: 'Permission needed',
        text: `Allow CTPAT Inspections to send email for you, or reports keep coming from the app's account.`,
      };
    case 'needs_admin':
      return {
        title: 'Your organisation must approve',
        text: `Your company's IT admin has to approve CTPAT Inspections for ${name} first. Until then, reports come from the app's account with replies going to you.`,
      };
    case 'cancelled':
      return { title: 'Not connected', text: 'Nothing was changed.' };
    default:
      return { title: 'Could not connect', text: 'Something went wrong. Please try again later.' };
  }
};

/** Reads `status` from the address the server sends the browser back to. */
export const outcomeFromUrl = (url: string): ConnectOutcome => {
  const status = Linking.parse(url).queryParams?.status;
  return OUTCOMES.includes(status as ConnectOutcome) ? (status as ConnectOutcome) : 'error';
};

class MailConnectService {
  /** null when the server does not offer the feature (older server, or switched off). */
  async status(): Promise<MailConnectionStatus | null> {
    const response = await ApiService.getMailConnection();
    if (response.success) return response.data;
    if (response.error.statusCode === 404) return null;
    throw new Error(response.error.message);
  }

  /**
   * Opens the provider's sign-in page and waits for the browser to come back. If the return
   * address opens the app another way (for example as a new screen), the mail-connected screen
   * shows the result instead.
   */
  async connect(provider: MailProvider): Promise<ConnectOutcome> {
    const returnUrl = Linking.createURL('mail-connected');
    const response = await ApiService.startMailConnect(provider, returnUrl);
    if (!response.success) throw new Error(response.error.message);

    const result = await WebBrowser.openAuthSessionAsync(response.data.url, returnUrl);
    if (result.type !== 'success') return 'cancelled';
    return outcomeFromUrl(result.url);
  }

  async disconnect(): Promise<void> {
    const response = await ApiService.disconnectMail();
    if (!response.success) throw new Error(response.error.message);
  }
}

export default new MailConnectService();
