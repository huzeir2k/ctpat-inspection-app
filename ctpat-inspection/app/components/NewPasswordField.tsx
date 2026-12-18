import React, { forwardRef, useState } from 'react';
import { TextInput } from 'react-native';
import AuthField from './AuthField';
import PasswordRules from './PasswordRules';
import { PASSWORD_MAX_LENGTH } from '../models/passwordRules';

interface Props {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  onSubmitEditing: () => void;
  editable: boolean;
}

/** For choosing a password: a Show/Hide button, and the rules ticked off below as they are met. */
const NewPasswordField = forwardRef<TextInput, Props>((props, ref) => {
  const [isShown, setIsShown] = useState(false);
  return (
    <>
      <AuthField
        ref={ref}
        {...props}
        secureTextEntry={!isShown}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        maxLength={PASSWORD_MAX_LENGTH + 1}
        returnKeyType="go"
        action={{ label: isShown ? 'Hide' : 'Show', onPress: () => setIsShown((shown) => !shown) }}
      />
      <PasswordRules password={props.value} />
    </>
  );
});
NewPasswordField.displayName = 'NewPasswordField';

export default NewPasswordField;
