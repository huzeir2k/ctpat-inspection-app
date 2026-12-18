import React, { useRef, useState } from 'react';
import { TextInput } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AuthButton from './components/AuthButton';
import AuthScreen from './components/AuthScreen';
import CodeField from './components/CodeField';
import NewPasswordField from './components/NewPasswordField';
import ResendButton from './components/ResendButton';
import useAuthSubmit from './components/useAuthSubmit';
import { VERIFICATION_CODE_LENGTH, validateVerificationCode } from './models/accountFields';
import { checkPassword } from './models/passwordRules';
import SupabaseAuthService from './services/SupabaseAuthService';

/**
 * Step 2 of a password reset: the emailed code plus the new password. On success the user
 * is signed in with the new password and the root layout moves them to the home screen.
 */
export default function ResetPasswordScreen() {
  const router = useRouter();
  const { email } = useLocalSearchParams<{ email?: string }>();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const { notice, isSubmitting, submit, showError, showInfo, clearNotice } = useAuthSubmit();
  const passwordInput = useRef<TextInput>(null);

  if (!email) {
    return (
      <AuthScreen title="Reset password" subtitle="Start from the forgot password screen to get a code.">
        <AuthButton title="Back" onPress={() => router.replace('/forgot-password')} />
      </AuthScreen>
    );
  }

  const handleReset = () => {
    const problem = validateVerificationCode(code) ?? checkPassword(password).message;
    if (problem) {
      showError(problem);
      return;
    }
    submit(() => SupabaseAuthService.resetPasswordWithCode(email, code.trim(), password));
  };

  const handleResend = (restartWait: () => void) => {
    submit(async () => {
      await SupabaseAuthService.requestPasswordReset(email);
      restartWait();
      showInfo('If the address has an account, a new code is on its way.');
    });
  };

  return (
    <AuthScreen
      title="Choose a new password"
      subtitle={`If ${email} has an account, we sent a ${VERIFICATION_CODE_LENGTH}-digit code to it.`}
      notice={notice}
    >
      <CodeField
        value={code}
        onChangeText={(value) => {
          setCode(value);
          if (notice) clearNotice();
        }}
        returnKeyType="next"
        onSubmitEditing={() => passwordInput.current?.focus()}
        blurOnSubmit={false}
        editable={!isSubmitting}
      />
      <NewPasswordField
        ref={passwordInput}
        label="New password"
        value={password}
        onChangeText={(value) => {
          setPassword(value);
          if (notice) clearNotice();
        }}
        onSubmitEditing={handleReset}
        editable={!isSubmitting}
      />

      <AuthButton title="Set new password" onPress={handleReset} isLoading={isSubmitting} />
      <ResendButton onPress={handleResend} />
      <AuthButton title="Back to sign in" variant="link" onPress={() => router.replace('/login')} />
    </AuthScreen>
  );
}
