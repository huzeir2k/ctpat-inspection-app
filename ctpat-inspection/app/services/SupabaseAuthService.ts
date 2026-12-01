/**
 * Supabase Auth Service
 * Real user accounts (email/password) backing both backends' JWT verification.
 * Session is persisted via a custom storage adapter: AES key in expo-secure-store,
 * encrypted session blob in AsyncStorage (SecureStore alone is capped at 2KB, too
 * small for a JWT session payload).
 */
import 'react-native-get-random-values';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, isAuthRetryableFetchError, Session } from '@supabase/supabase-js';
import * as aesjs from 'aes-js';
import * as Linking from 'expo-linking';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { AppState, Platform } from 'react-native';
import { describeLinkError, linkNeedsNewPassword, OAuthRedirectError, parseAuthRedirect } from '../models/authRedirect';
import ApiService from './ApiService';

const MUST_CHOOSE_PASSWORD_KEY = 'ctpat_must_choose_password';

// Lets the sign-in browser window hand its result back to the app (needed on web; harmless on phones).
WebBrowser.maybeCompleteAuthSession();

// expo-secure-store falls back to unencrypted storage on web anyway, so just use AsyncStorage there.
class LargeSecureStore {
  private async encrypt(key: string, value: string): Promise<string> {
    const encryptionKey = crypto.getRandomValues(new Uint8Array(256 / 8));
    const cipher = new aesjs.ModeOfOperation.ctr(encryptionKey, new aesjs.Counter(1));
    const encryptedBytes = cipher.encrypt(aesjs.utils.utf8.toBytes(value));

    await SecureStore.setItemAsync(key, aesjs.utils.hex.fromBytes(encryptionKey));

    return aesjs.utils.hex.fromBytes(encryptedBytes);
  }

  private async decrypt(key: string, value: string): Promise<string | null> {
    const encryptionKeyHex = await SecureStore.getItemAsync(key);
    if (!encryptionKeyHex) {
      return null;
    }

    const cipher = new aesjs.ModeOfOperation.ctr(
      aesjs.utils.hex.toBytes(encryptionKeyHex),
      new aesjs.Counter(1)
    );
    const decryptedBytes = cipher.decrypt(aesjs.utils.hex.toBytes(value));

    return aesjs.utils.utf8.fromBytes(decryptedBytes);
  }

  async getItem(key: string): Promise<string | null> {
    const encrypted = await AsyncStorage.getItem(key);
    if (!encrypted) {
      return null;
    }
    return this.decrypt(key, encrypted);
  }

  async setItem(key: string, value: string): Promise<void> {
    const encrypted = await this.encrypt(key, value);
    await AsyncStorage.setItem(key, encrypted);
  }

  async removeItem(key: string): Promise<void> {
    await AsyncStorage.removeItem(key);
    await SecureStore.deleteItemAsync(key).catch(() => {});
  }
}

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    '⚠️  EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY not set — auth will not work until configured in .env.local'
  );
}

// `typeof window === 'undefined'` guards Expo Router's SSR/static-export render pass;
// Platform.OS is not reliable there (it doesn't report 'web' during that pass).
const authStorage =
  typeof window === 'undefined' ? undefined : Platform.OS === 'web' ? AsyncStorage : new LargeSecureStore();

// Supabase's own default key, spelled out so getSession() can read the stored sign-in
// directly when the phone is offline (see there). Same value as before: nobody is signed out.
const storageKey = (() => {
  try {
    return `sb-${new URL(supabaseUrl || '').hostname.split('.')[0]}-auth-token`;
  } catch {
    return 'sb-auth-token';
  }
})();

export const supabase = createClient(supabaseUrl || '', supabaseAnonKey || '', {
  auth: {
    storage: authStorage,
    storageKey,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Supabase's token auto-refresh timer only ticks while the app is foregrounded.
AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});

type SessionListener = (session: Session | null) => void;

export interface SignUpDetails {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  truckNumber: string;
}

class SupabaseAuthService {
  private listeners = new Set<SessionListener>();
  private isListening = false;
  // While an emailed code is being used, Supabase briefly signs the user in. The app must not
  // treat that as a finished sign-in: after a reset it waits for the new password to be saved,
  // and after confirming a new account the user signs in themselves.
  private isHoldingSessionEvents = false;
  // "Continue with Google" handles its own return address; email-link handling stays out of it.
  private isOAuthInProgress = false;
  private mustChoosePassword = false;
  private passwordFlagListeners = new Set<(value: boolean) => void>();
  private linkError: string | null = null;
  private linkErrorListeners = new Set<(message: string) => void>();

  async signInWithPassword(email: string, password: string): Promise<Session> {
    // Signing in with a password proves the user has one; forget any unfinished recovery.
    await this.setMustChoosePassword(false);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.session) {
      throw error || new Error('Sign-in did not return a session');
    }
    return data.session;
  }

  /**
   * Creates the account and makes Supabase email a verification code. The account cannot
   * sign in until the code is entered (the project's "Confirm email" setting must be on).
   * Supabase gives the same answer for an address that already has an account, so callers
   * must not tell the user whether the address was new.
   */
  async signUp({ email, password, firstName, lastName, truckNumber }: SignUpDetails): Promise<void> {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { first_name: firstName, last_name: lastName, truck_number: truckNumber } },
    });
    if (error) throw error;
  }

  /**
   * Confirms the email with the emailed code. The user is not left signed in: they go to the
   * sign-in screen and use the email and password they chose.
   */
  async verifySignupCode(email: string, code: string): Promise<void> {
    this.isHoldingSessionEvents = true;
    try {
      const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'signup' });
      if (error) throw error;
      // The code itself signs the user in; end that session on this device.
      await supabase.auth.signOut({ scope: 'local' });
    } finally {
      this.isHoldingSessionEvents = false;
      this.notify(await this.getSession());
    }
  }

  /**
   * Opens Google's sign-in page in the system browser and, when the user comes back, signs
   * them in with the session Supabase returns. First-time Google users get an account here;
   * Google has already verified their email address.
   * Closing the browser without finishing is not an error.
   */
  async signInWithGoogle(): Promise<void> {
    const redirectTo = Linking.createURL('auth-callback');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
    });
    if (error || !data.url) throw error ?? new OAuthRedirectError('No sign-in address was returned');

    this.isOAuthInProgress = true;
    let result: WebBrowser.WebBrowserAuthSessionResult;
    try {
      result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    } finally {
      this.isOAuthInProgress = false;
    }
    if (result.type !== 'success') return;

    const { accessToken, refreshToken, error: problem } = parseAuthRedirect(result.url);
    if (!accessToken || !refreshToken) {
      throw new OAuthRedirectError(problem ?? 'The sign-in did not return a session');
    }
    const { error: sessionError } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    if (sessionError) throw sessionError;
  }

  async resendSignupCode(email: string): Promise<void> {
    const { error } = await supabase.auth.resend({ type: 'signup', email });
    if (error) throw error;
  }

  /** Emails a reset code if the address has an account. Supabase gives the same answer either way. */
  async requestPasswordReset(email: string): Promise<void> {
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) throw error;
  }

  /**
   * Checks the emailed code and saves the new password. On success the user ends up signed in.
   * If the password cannot be saved, the temporary sign-in is dropped, so nobody is left
   * signed in without having chosen a password.
   */
  async resetPasswordWithCode(email: string, code: string, newPassword: string): Promise<void> {
    this.isHoldingSessionEvents = true;
    try {
      const { error: codeError } = await supabase.auth.verifyOtp({ email, token: code, type: 'recovery' });
      if (codeError) throw codeError;

      const { error: passwordError } = await supabase.auth.updateUser({ password: newPassword });
      if (passwordError) {
        await supabase.auth.signOut({ scope: 'local' });
        throw passwordError;
      }
    } finally {
      this.isHoldingSessionEvents = false;
      this.notify(await this.getSession());
    }
    await this.reportPasswordChange();
  }

  async signOut(): Promise<void> {
    await this.setMustChoosePassword(false);
    await supabase.auth.signOut();
  }

  /**
   * Handles an address the app was opened with. Only Supabase email links are handled here
   * (password recovery, magic link, invitation): they carry a `type`, or an error from
   * Supabase. Anything else, including Google's return, is left alone.
   *
   * Recovery and invitation links sign the user in and then require a new password before
   * the app can be used (see mustChoosePassword). Magic links simply sign the user in.
   * Throws a readable error for an expired, used or broken link.
   * @returns whether the address was an email link
   */
  async handleEmailLink(url: string): Promise<boolean> {
    // During "Continue with Google", the return address is handled by signInWithGoogle.
    if (this.isOAuthInProgress) return false;

    const link = parseAuthRedirect(url);
    if (!link.type && !link.errorCode) return false;
    if (link.error || link.errorCode) throw new OAuthRedirectError(describeLinkError(link));
    if (!link.accessToken || !link.refreshToken) throw new OAuthRedirectError('The link could not be used. Please try again.');

    // Set before signing in, so the app opens on the new-password screen, never on home.
    const needsPassword = linkNeedsNewPassword(link.type);
    await this.setMustChoosePassword(needsPassword);

    const { error } = await supabase.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken });
    if (error) {
      if (needsPassword) await this.setMustChoosePassword(false);
      throw error;
    }
    return true;
  }

  /** A problem with an email link, for the sign-in screen to show. */
  reportLinkError(message: string): void {
    this.linkError = message;
    this.linkErrorListeners.forEach((listener) => listener(message));
  }

  /**
   * Shows the latest link problem to `listener` (now, if there is one, and when one happens).
   * Each problem is shown once. Returns an unsubscribe function.
   */
  onLinkError(listener: (message: string) => void): () => void {
    if (this.linkError) {
      listener(this.linkError);
      this.linkError = null;
    }
    const deliver = (message: string) => {
      listener(message);
      this.linkError = null;
    };
    this.linkErrorListeners.add(deliver);
    return () => {
      this.linkErrorListeners.delete(deliver);
    };
  }

  /** True after a recovery or invitation link, until a new password has been saved. */
  getMustChoosePassword(): boolean {
    return this.mustChoosePassword;
  }

  /** Reads the saved flag, so closing the app on the new-password screen does not skip it. */
  async loadMustChoosePassword(): Promise<boolean> {
    try {
      this.mustChoosePassword = (await AsyncStorage.getItem(MUST_CHOOSE_PASSWORD_KEY)) === 'true';
    } catch {
      this.mustChoosePassword = false;
    }
    return this.mustChoosePassword;
  }

  onMustChoosePasswordChange(listener: (value: boolean) => void): () => void {
    this.passwordFlagListeners.add(listener);
    return () => {
      this.passwordFlagListeners.delete(listener);
    };
  }

  private async setMustChoosePassword(value: boolean): Promise<void> {
    this.mustChoosePassword = value;
    this.passwordFlagListeners.forEach((listener) => listener(value));
    try {
      if (value) await AsyncStorage.setItem(MUST_CHOOSE_PASSWORD_KEY, 'true');
      else await AsyncStorage.removeItem(MUST_CHOOSE_PASSWORD_KEY);
    } catch (error) {
      console.warn('Could not save the new-password flag:', error);
    }
  }

  /**
   * Saves a new password for the signed-in user (after a recovery or invitation link), then
   * lets the user and the administrator know.
   */
  async updatePassword(newPassword: string): Promise<void> {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
    await this.setMustChoosePassword(false);
    await this.reportPasswordChange();
  }

  /**
   * Asks the backend to email the user and the administrator that the password changed.
   * Best effort: the password is already changed, so a failure here is only logged.
   */
  private async reportPasswordChange(): Promise<void> {
    try {
      const session = await this.getSession();
      if (!session) return;
      ApiService.setToken(session.access_token);
      const response = await ApiService.notifyPasswordChanged();
      if (!response.success) console.warn('Password change notice not sent:', response.error.message);
    } catch (error) {
      console.warn('Password change notice not sent:', error);
    }
  }

  async getSession(): Promise<Session | null> {
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      // The sign-in token lasts an hour. Without signal Supabase cannot renew it and reports
      // no session, although the sign-in is still stored and will renew once online. Use the
      // stored one so an inspector without signal is not sent to the sign-in screen.
      if (isAuthRetryableFetchError(error)) return this.getStoredSession();
      console.error('Error retrieving Supabase session:', error);
      return null;
    }
    return data.session;
  }

  /** The sign-in saved on the device, without renewing it (null if there is none). */
  private async getStoredSession(): Promise<Session | null> {
    try {
      const raw = await authStorage?.getItem(storageKey);
      const stored = raw ? (JSON.parse(raw) as Session) : null;
      return stored?.user?.id && stored.refresh_token ? stored : null;
    } catch (error) {
      console.error('Could not read the stored sign-in:', error);
      return null;
    }
  }

  /**
   * Subscribe to sign-in/sign-out/token-refresh events. Returns an unsubscribe function.
   */
  onAuthStateChange(callback: SessionListener): () => void {
    this.listeners.add(callback);
    this.listenToSupabase();
    return () => {
      this.listeners.delete(callback);
    };
  }

  // Subscribed on first use rather than at import, so the static-export render pass never starts it.
  private listenToSupabase() {
    if (this.isListening) return;
    this.isListening = true;
    supabase.auth.onAuthStateChange((event, session) => {
      if (this.isHoldingSessionEvents) return;
      // At start-up without signal Supabase reports "no session" when it cannot renew an
      // expired token, although the sign-in is kept. Only a real sign-out ends the session.
      if (!session && event !== 'SIGNED_OUT') {
        this.getSession().then((stored) => this.notify(stored));
        return;
      }
      this.notify(session);
    });
  }

  private notify(session: Session | null) {
    this.listeners.forEach((listener) => listener(session));
  }
}

export default new SupabaseAuthService();
