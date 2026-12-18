import React, { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AuthButton from './components/AuthButton';
import AuthScreen from './components/AuthScreen';
import CodeField from './components/CodeField';
import ResendButton from './components/ResendButton';
import useAuthSubmit from './components/useAuthSubmit';
import { VERIFICATION_CODE_LENGTH, validateVerificationCode } from './models/accountFields';
import SupabaseAuthService from './services/SupabaseAuthService';

/**
 * Asks for the code Supabase emailed after sign-up. A correct code confirms the address and
 * sends the user to the sign-in screen, with their email filled in.
 */
export default function VerifyEmailScreen() {
  const router = useRouter();
  const { email } = useLocalSearchParams<{ email?: string }>();
  const [code, setCode] = useState('');
  const { notice, isSubmitting, submit, showError, showInfo, clearNotice } = useAuthSubmit();

  if (!email) {
    return (
      <AuthScreen title="Confirm your email" subtitle="Start from the sign-up screen to get a code.">
        <AuthButton title="Back to sign up" onPress={() => router.replace('/signup')} />
      </AuthScreen>
    );
  }

  const handleVerify = () => {
    const problem = validateVerificationCode(code);
    if (problem) {
      showError(problem);
      return;
    }
    submit(async () => {
      await SupabaseAuthService.verifySignupCode(email, code.trim());
      // Confirmed. The user signs in themselves with the password they chose.
      router.replace({ pathname: '/login', params: { email, confirmed: '1' } });
    });
  };

  const handleResend = (restartWait: () => void) => {
    submit(async () => {
      await SupabaseAuthService.resendSignupCode(email);
      restartWait();
      showInfo('If the address can be registered, a new code is on its way.');
    });
  };

  return (
    <AuthScreen
      title="Confirm your email"
      subtitle={`If ${email} can be registered, we sent a ${VERIFICATION_CODE_LENGTH}-digit code to it. Enter the code below.`}
      notice={notice}
    >
      <CodeField
        value={code}
        onChangeText={(value) => {
          setCode(value);
          if (notice) clearNotice();
        }}
        returnKeyType="go"
        onSubmitEditing={handleVerify}
        editable={!isSubmitting}
      />

      <AuthButton title="Confirm email" onPress={handleVerify} isLoading={isSubmitting} />
      <ResendButton onPress={handleResend} />
      <AuthButton title="Use a different email" variant="link" onPress={() => router.replace('/signup')} />
      <AuthButton title="Already confirmed? Sign in" variant="link" onPress={() => router.replace('/login')} />
    </AuthScreen>
  );
}
