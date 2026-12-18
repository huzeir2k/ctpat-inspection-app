import React, { useEffect, useState } from 'react';
import { AlertButton, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { COLORS, FONT, RADIUS, SPACING } from '../models/theme';
import AppButton, { ButtonVariant } from './AppButton';
import Text from './AppText';
import { AlertRequest, closeAlert, subscribeAlerts } from '../services/WebAlert';

const variantOf = (button: AlertButton, isLast: boolean): ButtonVariant => {
  if (button.style === 'destructive') return 'danger';
  if (button.style === 'cancel') return 'secondary';
  return isLast ? 'primary' : 'secondary';
};

/**
 * Shows Alert.alert messages as an in-app dialog on the web (see services/WebAlert.ts).
 * Rendered once, at the root. Renders nothing on phones, which use native alerts.
 */
export default function AlertHost() {
  const [request, setRequest] = useState<AlertRequest | null>(null);

  useEffect(() => (Platform.OS === 'web' ? subscribeAlerts(setRequest) : undefined), []);

  if (!request) return null;

  const { id, title, message, buttons, options } = request;
  const cancelButton = buttons.find((button) => button.style === 'cancel');
  // Escape / tapping outside: like the native alert, only when there is a way to say no.
  const dismiss = () => {
    if (cancelButton) closeAlert(id, cancelButton);
    else if (options?.cancelable || buttons.length === 1) closeAlert(id, buttons.length === 1 ? buttons[0] : undefined);
  };

  return (
    <Modal transparent visible animationType="none" onRequestClose={dismiss}>
      <View style={styles.backdrop}>
        <View style={styles.dialog} role="alertdialog" aria-modal aria-label={title} testID="app-dialog">
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          {message ? (
            <ScrollView style={styles.messageScroll}>
              <Text style={styles.message}>{message}</Text>
            </ScrollView>
          ) : null}
          <View style={styles.buttons}>
            {buttons.map((button, index) => (
              <AppButton
                key={`${index}-${button.text}`}
                title={button.text ?? 'OK'}
                variant={variantOf(button, index === buttons.length - 1)}
                onPress={() => closeAlert(id, button)}
              />
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  dialog: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  title: { fontSize: FONT.heading, fontWeight: '800', color: COLORS.text },
  messageScroll: { flexGrow: 0 },
  message: { fontSize: FONT.body, color: COLORS.text, lineHeight: 26 },
  buttons: { gap: SPACING.sm, marginTop: SPACING.sm },
});
