import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import AuthButton from './components/AuthButton';
import Text from './components/AppText';
import { COLORS, FONT } from './models/theme';
import SupabaseAuthService from './services/SupabaseAuthService';

// If this screen is the one the sign-in browser returned to (web), pass the result back to the app.
WebBrowser.maybeCompleteAuthSession();

/**
 * Where Google sign-in and links in Supabase emails (password recovery, magic link,
 * invitation) return to: ctpatinspection://auth-callback. The root layout reads the address
 * and signs the user in; once the session is saved the layout replaces this screen. If the
 * link was expired or already used, this screen says so.
 */
export default function AuthCallbackScreen() {
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => SupabaseAuthService.onLinkError(setProblem), []);

  return (
    <View style={styles.container}>
      {problem ? (
        <Text style={styles.problem} accessibilityRole="alert">{problem}</Text>
      ) : (
        <>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.text}>Finishing sign-in…</Text>
        </>
      )}
      <AuthButton title="Back to sign in" variant={problem ? 'primary' : 'link'} onPress={() => router.replace('/login')} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.background, padding: 24 },
  text: { marginTop: 16, fontSize: FONT.body, color: COLORS.text },
  problem: { fontSize: FONT.body, fontWeight: '700', color: COLORS.danger, textAlign: 'center' },
});
