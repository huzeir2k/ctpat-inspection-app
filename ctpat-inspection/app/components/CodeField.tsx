import React from 'react';
import { TextInputProps } from 'react-native';
import AuthField from './AuthField';
import { VERIFICATION_CODE_LENGTH } from '../models/accountFields';

interface Props extends TextInputProps {
  onChangeText: (code: string) => void;
}

/** The input for an emailed code. Anything that is not a digit is dropped. */
export default function CodeField({ onChangeText, ...inputProps }: Props) {
  return (
    <AuthField
      label="Code"
      placeholder={'0'.repeat(VERIFICATION_CODE_LENGTH)}
      onChangeText={(value) => onChangeText(value.replace(/[^0-9]/g, ''))}
      keyboardType="number-pad"
      autoComplete="one-time-code"
      textContentType="oneTimeCode"
      maxLength={VERIFICATION_CODE_LENGTH}
      {...inputProps}
    />
  );
}
