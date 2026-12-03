import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from './AppText';
import Icon, { IconName } from './Icon';
import { getFormById } from '../models/InspectionForm';
import { OutboxItem } from '../models/outbox';
import { COLORS, CONTENT_MAX_WIDTH, FONT, MIN_TOUCH_TARGET, RADIUS, SPACING } from '../models/theme';
import OutboxService, { OutboxEvent } from '../services/OutboxService';
import SettingsService from '../services/SettingsService';

interface Message {
  kind: 'info' | 'success' | 'problem';
  text: string;
  /** Where "Open" goes for a problem. */
  open?: '/history' | '/settings';
}

// Long enough to read in a truck cab; problems stay until dismissed or opened.
const SHOW_FOR_MS = 6000;

const nameOf = (item: OutboxItem) => {
  const bill = item.summary.freightBillNumber;
  const form = getFormById(item.summary.formId)?.label ?? 'Inspection';
  return bill ? `Freight bill ${bill}` : form;
};

/** Turns a sending event into a message, or null if the inspector does not want this kind. */
const toMessage = (event: OutboxEvent, wantsUpdates: boolean): Message | null => {
  switch (event.type) {
    case 'back_online':
      if (!wantsUpdates) return null;
      return {
        kind: 'info',
        text: `Back online. Sending ${event.count} waiting ${event.count === 1 ? 'inspection' : 'inspections'}…`,
      };
    case 'sent': {
      const { item } = event;
      // Always shown: the inspector should reconnect, or every report comes from the app account.
      if (item.recipientEmail && item.connectionProblem) {
        return {
          kind: 'problem',
          text: `${nameOf(item)} was emailed from the app's account because your email connection stopped working. Reconnect it in Settings.`,
          open: '/settings',
        };
      }
      // Reports are emailed from the inspector's own mail app, which only they can open:
      // always say so, since it waits for them.
      if (!item.recipientEmail) {
        return { kind: 'success', text: `${nameOf(item)} was uploaded. Open History to email it.`, open: '/history' };
      }
      if (!wantsUpdates) return null;
      const from = item.emailedAs === 'user' && item.emailedFrom ? ` from ${item.emailedFrom}` : '';
      return {
        kind: 'success',
        text: item.recipientEmail
          ? `${nameOf(item)} was sent and emailed to ${item.recipientEmail}${from}.`
          : `${nameOf(item)} was sent.`,
      };
    }
    case 'needs_attention':
      // Always shown: the inspector has to do something about it.
      return { kind: 'problem', text: `${nameOf(event.item)} could not be sent. Open History to fix it.`, open: '/history' };
  }
};

const LOOK: Record<Message['kind'], { icon: IconName; color: string; background: string }> = {
  info: { icon: 'wifi', color: COLORS.primary, background: COLORS.primarySoft },
  success: { icon: 'check-circle', color: COLORS.success, background: COLORS.successSoft },
  problem: { icon: 'alert-circle', color: COLORS.danger, background: COLORS.dangerSoft },
};

/**
 * A banner at the bottom of the screen that says what the outbox did in the background:
 * the signal came back, an inspection was sent, or one needs attention.
 * "Sending updates" in Settings turns the first two off.
 */
export default function StatusToast() {
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState<Message | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let wantsUpdates = true;
    SettingsService.load().then((settings) => (wantsUpdates = settings.notificationsEnabled));
    const stopSettings = SettingsService.subscribe((settings) => (wantsUpdates = settings.notificationsEnabled));

    const stopEvents = OutboxService.onEvent((event) => {
      const next = toMessage(event, wantsUpdates);
      if (!next) return;
      setMessage((current) => (current?.kind === 'problem' && next.kind !== 'problem' ? current : next));
      if (timer.current) clearTimeout(timer.current);
      if (next.kind !== 'problem') timer.current = setTimeout(() => setMessage(null), SHOW_FOR_MS);
    });

    return () => {
      stopSettings();
      stopEvents();
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  if (!message) return null;
  const look = LOOK[message.kind];
  const dismiss = () => setMessage(null);

  return (
    <View pointerEvents="box-none" style={[styles.holder, { bottom: insets.bottom + SPACING.lg }]}>
      <View
        style={[styles.toast, { backgroundColor: look.background, borderColor: look.color }]}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        aria-live="polite"
        testID="status-toast"
      >
        <Icon name={look.icon} size={30} color={look.color} />
        <Text style={styles.text}>{message.text}</Text>
        {message.kind === 'problem' && (
          <TouchableOpacity
            style={styles.action}
            onPress={() => {
              const target = message.open ?? '/history';
              dismiss();
              router.push(target);
            }}
            accessibilityRole="button"
          >
            <Text chrome style={[styles.actionText, { color: look.color }]}>Open</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={styles.close} onPress={dismiss} accessibilityRole="button" accessibilityLabel="Dismiss message">
          <Icon name="close" size={28} color={COLORS.text} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  holder: {
    position: 'absolute',
    left: SPACING.lg,
    right: SPACING.lg,
    alignItems: 'center',
  },
  toast: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.md,
    paddingLeft: SPACING.lg,
    paddingRight: SPACING.sm,
    borderRadius: RADIUS,
    borderWidth: 2,
    // Lifted off the screen so it reads as a message, not part of the page.
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 6,
  },
  text: { flex: 1, fontSize: FONT.body, fontWeight: '700', color: COLORS.text },
  action: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', paddingHorizontal: SPACING.sm },
  actionText: { fontSize: FONT.body, fontWeight: '800', textDecorationLine: 'underline' },
  close: { minWidth: MIN_TOUCH_TARGET, minHeight: MIN_TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
});
