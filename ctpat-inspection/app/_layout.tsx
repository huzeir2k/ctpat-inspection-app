import { useEffect, useState } from 'react';
import { Alert, Platform } from 'react-native';
import * as Linking from 'expo-linking';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import type { Session } from '@supabase/supabase-js';
import AlertHost from './components/AlertHost';
import StatusToast from './components/StatusToast';
import ApiService from './services/ApiService';
import OutboxService from './services/OutboxService';
import SettingsService from './services/SettingsService';
import SupabaseAuthService from './services/SupabaseAuthService';
import { installWebAlert } from './services/WebAlert';

// On the web Alert.alert does nothing by itself; show its messages as an in-app dialog.
installWebAlert();

// Keep the native splash screen up until we know whether someone is signed in, so the
// home screen never flashes before the login screen.
SplashScreen.preventAutoHideAsync().catch(() => {});

/** Applies a user-configured backend URL (Settings screen), if one was saved. */
const loadBackendUrlOverride = async () => {
  const { backendUrl } = await SettingsService.load();
  if (backendUrl) ApiService.setBaseUrl(backendUrl);
};

/**
 * Signs the user in from a Supabase email link (password recovery, magic link, invitation).
 * Other addresses are ignored. A bad link (expired, already used) is reported on the
 * sign-in screen, or in a pop-up if someone is already signed in.
 */
const handleOpenedLink = async (url: string | null) => {
  if (!url) return;
  try {
    const wasEmailLink = await SupabaseAuthService.handleEmailLink(url);
    // On the web the tokens sit in the address bar; remove them once used.
    if (wasEmailLink && Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.replaceState(null, '', window.location.pathname);
    }
  } catch (error: any) {
    const message = error?.message || 'The link could not be used. Please try again.';
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.replaceState(null, '', window.location.pathname);
    }
    if (await SupabaseAuthService.getSession()) {
      Alert.alert('Link not used', message);
    } else {
      SupabaseAuthService.reportLinkError(message);
    }
  }
};

/** Keeps ApiService's bearer token in step with the signed-in session. */
const applySession = (session: Session | null) => {
  if (session) {
    ApiService.initialize(session.access_token);
  } else {
    ApiService.setToken('');
  }
};

export default function RootLayout() {
  // undefined = still checking, null = signed out, Session = signed in
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  // After a password recovery or invitation link: signed in, but must choose a password first.
  const [mustChoosePassword, setMustChoosePassword] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const start = async () => {
      await loadBackendUrlOverride();
      await SupabaseAuthService.loadMustChoosePassword();

      // The app may have been opened by tapping a link in a Supabase email.
      await handleOpenedLink(await Linking.getInitialURL());

      let initial: Session | null = null;
      try {
        initial = await SupabaseAuthService.getSession();
      } catch (error) {
        console.error('Error reading the saved session:', error);
      }

      if (cancelled) return;
      applySession(initial);
      setSession(initial);
      setMustChoosePassword(initial !== null && SupabaseAuthService.getMustChoosePassword());
      SplashScreen.hideAsync().catch(() => {});

      // Informational only: do not make the user wait for it (a sleeping server can take a while).
      if (initial) {
        ApiService.healthCheck().then((healthy) => {
          if (!healthy) console.warn('Backend may not be available');
        });
      }
    };

    start();

    // Sign-in, sign-out and token refresh all arrive here.
    const unsubscribe = SupabaseAuthService.onAuthStateChange((next) => {
      applySession(next);
      setSession(next);
    });
    const unsubscribePasswordFlag = SupabaseAuthService.onMustChoosePasswordChange(setMustChoosePassword);
    // A link tapped while the app is already open.
    const linkSubscription = Linking.addEventListener('url', ({ url }) => handleOpenedLink(url));

    return () => {
      cancelled = true;
      unsubscribe();
      unsubscribePasswordFlag();
      linkSubscription.remove();
    };
  }, []);

  const isSignedIn = session !== null && session !== undefined;
  const canUseApp = isSignedIn && !mustChoosePassword;

  // Send inspections that were submitted without signal, now and whenever the connection returns.
  useEffect(() => {
    if (!canUseApp) return;
    return OutboxService.start();
  }, [canUseApp]);

  // Render nothing while the splash screen is still showing.
  if (session === undefined) {
    return null;
  }

  // Stack.Protected removes the screens that do not apply: signed out, only the sign-in, sign-up
  // and password-reset screens exist; signed in, they are gone. When the session changes the router moves to the first
  // screen that is still available, so no screen navigates to another by hand.
  return (
    <>
      {/* Dark icons by default; screens with the blue header switch to white while they are open. */}
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={canUseApp}>
          <Stack.Screen name="index" />
          <Stack.Screen name="inspection" />
          <Stack.Screen name="history" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="mail-connected" />
        </Stack.Protected>
        {/* Signed in by a recovery or invitation link: only the new-password screen exists. */}
        <Stack.Protected guard={isSignedIn && mustChoosePassword}>
          <Stack.Screen name="new-password" />
        </Stack.Protected>
        <Stack.Protected guard={!isSignedIn}>
          <Stack.Screen name="login" />
          <Stack.Screen name="signup" />
          <Stack.Screen name="verify-email" />
          <Stack.Screen name="forgot-password" />
          <Stack.Screen name="reset-password" />
          <Stack.Screen name="auth-callback" />
        </Stack.Protected>
      </Stack>
      {/* Says what happened to inspections sent in the background. */}
      {canUseApp && <StatusToast />}
      <AlertHost />
    </>
  );
}
