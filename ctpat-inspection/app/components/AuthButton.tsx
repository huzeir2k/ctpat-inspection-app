import React from 'react';
import { StyleSheet } from 'react-native';
import AppButton from './AppButton';
import { IconName } from './Icon';

interface Props {
  title: string;
  onPress: () => void;
  isLoading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  /** "primary" is the filled main action, "secondary" an outlined one, "link" a quiet text button. */
  variant?: 'primary' | 'secondary' | 'link';
}

/** A button on the signed-out screens: the app's standard button, spaced for a form. */
export default function AuthButton({ variant = 'primary', ...props }: Props) {
  return <AppButton {...props} variant={variant} style={styles[variant]} />;
}

const styles = StyleSheet.create({
  primary: { marginTop: 28 },
  secondary: { marginTop: 16 },
  link: { marginTop: 8 },
});
