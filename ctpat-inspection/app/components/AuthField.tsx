import React, { forwardRef } from 'react';
import { StyleSheet, TextInput, TextInputProps, TouchableOpacity, View } from 'react-native';
import Text from './AppText';
import { COLORS, FONT, INPUT_HEIGHT, RADIUS } from '../models/theme';

interface Props extends TextInputProps {
  label: string;
  /** Small text button at the right of the input, e.g. "Show" for passwords. */
  action?: { label: string; onPress: () => void };
}

/** A labelled text input in the style shared by all signed-out screens. */
const AuthField = forwardRef<TextInput, Props>(({ label, action, style, ...inputProps }, ref) => (
  <View style={styles.group}>
    <Text style={styles.label}>{label}</Text>
    <View style={styles.inputRow}>
      <TextInput
        ref={ref}
        style={[styles.input, action && styles.inputWithAction, style]}
        accessibilityLabel={label}
        {...inputProps}
      />
      {action ? (
        <TouchableOpacity style={styles.action} onPress={action.onPress} accessibilityRole="button">
          <Text chrome style={styles.actionText}>{action.label}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  </View>
));
AuthField.displayName = 'AuthField';

export default AuthField;

const styles = StyleSheet.create({
  group: { marginTop: 20 },
  label: { fontSize: FONT.body, fontWeight: '700', color: COLORS.text, marginBottom: 8 },
  inputRow: { justifyContent: 'center' },
  input: {
    minHeight: INPUT_HEIGHT,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.border,
    borderRadius: RADIUS,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: FONT.input,
    color: COLORS.text,
  },
  inputWithAction: { paddingRight: 88 },
  action: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    minWidth: 80,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { color: COLORS.primary, fontSize: FONT.body, fontWeight: '700' },
});
