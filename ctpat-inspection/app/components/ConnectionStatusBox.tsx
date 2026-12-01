import React from 'react';
import { StyleSheet, View } from 'react-native';
import Text from './AppText';
import Icon, { IconName } from './Icon';
import { COLORS, FONT, RADIUS, SPACING } from '../models/theme';
import { ConnectionStatus } from '../services/ConnectionService';

const LOOK: Record<ConnectionStatus | 'checking', { icon: IconName; color: string; background: string; title: string; detail: string }> = {
  online: {
    icon: 'check-circle',
    color: COLORS.success,
    background: COLORS.successSoft,
    title: 'Online',
    detail: 'Inspections are sent right away.',
  },
  no_internet: {
    icon: 'wifi-off',
    color: COLORS.warningText,
    background: COLORS.warningSoft,
    title: 'No internet connection',
    detail: 'Inspections are saved on this device and sent when the connection is back.',
  },
  server_unreachable: {
    icon: 'cloud-off-outline',
    color: COLORS.warningText,
    background: COLORS.warningSoft,
    title: "Can't reach the server right now",
    detail: 'Your internet works, but the server is not answering. It may be starting up. Inspections are saved and sent automatically.',
  },
  checking: {
    icon: 'wifi-sync',
    color: COLORS.textMuted,
    background: COLORS.surface,
    title: 'Checking connection…',
    detail: '',
  },
};

/** Says whether inspections can be sent now, and if not, whether it is the device or the server. */
export default function ConnectionStatusBox({ status }: { status: ConnectionStatus | 'checking' }) {
  const look = LOOK[status];
  return (
    <View
      style={[styles.box, { backgroundColor: look.background, borderColor: look.color }]}
      accessibilityLiveRegion="polite"
      aria-live="polite"
      testID="connection-status"
    >
      <Icon name={look.icon} size={30} color={look.color} />
      <View style={styles.text}>
        <Text style={[styles.title, { color: look.color }]}>{look.title}</Text>
        {look.detail ? <Text style={styles.detail}>{look.detail}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    borderRadius: RADIUS,
    borderWidth: 2,
    padding: SPACING.md,
    alignSelf: 'stretch',
  },
  text: { flex: 1 },
  title: { fontSize: FONT.body + 1, fontWeight: '800' },
  detail: { fontSize: FONT.small, color: COLORS.text, marginTop: 2 },
});
