import React, { useEffect, useState } from 'react';
import AuthButton from './components/AuthButton';
import AuthField from './components/AuthField';
import AuthScreen from './components/AuthScreen';
import PasswordRules from './components/PasswordRules';
import useAuthSubmit from './components/useAuthSubmit';
import { PASSWORD_MAX_LENGTH, checkPassword } from './models/passwordRules';
import SupabaseAuthService from './services/SupabaseAuthService';

/**
 * Shown after the user opens a password recovery link (or an invitation) from a Supabase
 * email. The link has already signed them in; the rest of the app stays closed until a new
 * password is saved. Saving emails the user and the administrator (see the backend's
 * /api/account/password-changed). The root layout then moves them to the home screen.
 */
export default function NewPasswordScreen() {
  const [email, setEmail] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const { notice, isSubmitting, submit, showError, clearNotice } = useAuthSubmit();

  useEffect(() => {
    SupabaseAuthService.getSession().then((session) => setEmail(session?.user.email ?? null));
  }, []);

  const handleSave = () => {
    const problem = checkPassword(password).message;
    if (problem) {
      showError(problem);
      return;
    }
    submit(() => SupabaseAuthService.updatePassword(password));
  };

  return (
    <AuthScreen
      title="Choose a new password"
      subtitle={email ? `For ${email}. You will use it to sign in from now on.` : 'You will use it to sign in from now on.'}
      notice={notice}
    >
      <AuthField
        label="New password"
        value={password}
        onChangeText={(value) => {
          setPassword(value);
          if (notice) clearNotice();
        }}
        secureTextEntry={!showPassword}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        maxLength={PASSWORD_MAX_LENGTH + 1}
        returnKeyType="go"
        onSubmitEditing={handleSave}
        editable={!isSubmitting}
        action={{ label: showPassword ? 'Hide' : 'Show', onPress: () => setShowPassword((shown) => !shown) }}
      />
      <PasswordRules password={password} />

      <AuthButton title="Save new password" icon="lock-reset" onPress={handleSave} isLoading={isSubmitting} />
      <AuthButton title="Cancel and sign out" variant="link" onPress={() => SupabaseAuthService.signOut()} disabled={isSubmitting} />
    </AuthScreen>
  );
}
