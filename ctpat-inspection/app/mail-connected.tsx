import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import AppButton from './components/AppButton';
import Text from './components/AppText';
import { COLORS, FONT, SPACING } from './models/theme';
import { ConnectOutcome, describeOutcome } from './services/MailConnectService';
import type { MailProvider } from './services/ApiService';

// In the web build this page may be the pop-up Google or Microsoft returned to: hand the result
// back to the page that opened it (which then closes this one).
WebBrowser.maybeCompleteAuthSession();

const OUTCOMES: ConnectOutcome[] = ['connected', 'mismatch', 'no_permission', 'needs_admin', 'cancelled', 'error'];

/**
 * Where the server sends the browser after "Connect Gmail" / "Connect Outlook":
 * ctpatinspection://mail-connected?status=...&provider=...
 * Usually the Settings screen already shows the result; this screen covers the cases where the
 * return address opened the app on its own.
 */
export default function MailConnectedScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ status?: string; provider?: string }>();
  const outcome = OUTCOMES.includes(params.status as ConnectOutcome) ? (params.status as ConnectOutcome) : 'error';
  const provider: MailProvider = params.provider === 'microsoft' ? 'microsoft' : 'google';
  const { title, text } = describeOutcome(outcome, provider);

  return (
    <View style={styles.container}>
      <Text style={[styles.title, outcome !== 'connected' && outcome !== 'cancelled' && styles.problem]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.text}>{text}</Text>
      <AppButton title="Back to Settings" icon="arrow-left" onPress={() => router.replace('/settings')} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  title: { fontSize: FONT.heading, fontWeight: '800', color: COLORS.text, textAlign: 'center' },
  problem: { color: COLORS.danger },
  text: { fontSize: FONT.body, color: COLORS.text, textAlign: 'center' },
});
