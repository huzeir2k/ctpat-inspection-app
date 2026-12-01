import React from 'react';
import { ActivityIndicator, StyleProp, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import { BUTTON_HEIGHT, COLORS, COMPACT_BUTTON_HEIGHT, FONT, RADIUS } from '../models/theme';
import Text from './AppText';
import Icon, { IconName } from './Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'success' | 'danger' | 'dangerOutline' | 'link';

interface Props {
  title: string;
  onPress: () => void;
  icon?: IconName;
  /**
   * primary: the main action (filled blue). secondary: other actions (outlined).
   * success: final "done" actions (filled green). danger: deletes (filled red).
   * dangerOutline: risky but not destructive, e.g. Sign Out. link: quiet text button.
   */
  variant?: ButtonVariant;
  /** A smaller button for use inside cards and lists. */
  compact?: boolean;
  isLoading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

const LOOK: Record<ButtonVariant, { background: string; border: string; text: string }> = {
  primary: { background: COLORS.primary, border: COLORS.primary, text: '#fff' },
  secondary: { background: COLORS.surface, border: COLORS.primary, text: COLORS.primary },
  success: { background: COLORS.success, border: COLORS.success, text: '#fff' },
  danger: { background: COLORS.danger, border: COLORS.danger, text: '#fff' },
  dangerOutline: { background: COLORS.surface, border: COLORS.danger, text: COLORS.danger },
  link: { background: 'transparent', border: 'transparent', text: COLORS.primary },
};

/** The app's button: big, high-contrast, with an optional icon before the label. */
export default function AppButton({
  title,
  onPress,
  icon,
  variant = 'primary',
  compact = false,
  isLoading = false,
  disabled = false,
  style,
}: Props) {
  const look = LOOK[variant];
  const isDisabled = disabled || isLoading;
  const iconSize = compact ? 22 : 26;

  return (
    <TouchableOpacity
      style={[
        styles.button,
        compact && styles.compact,
        variant === 'link' && styles.link,
        { backgroundColor: look.background, borderColor: look.border },
        isDisabled && styles.disabled,
        style,
      ]}
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      // The label alone, so the icon never becomes part of the button's spoken name.
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: isLoading }}
    >
      {isLoading ? (
        <ActivityIndicator color={look.text} />
      ) : (
        <View style={styles.row}>
          {icon ? <Icon name={icon} size={iconSize} color={look.text} /> : null}
          <Text chrome style={[styles.text, compact && styles.compactText, { color: look.text }]}>
            {title}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: BUTTON_HEIGHT,
    borderRadius: RADIUS,
    borderWidth: 2,
    paddingHorizontal: 20,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compact: {
    minHeight: COMPACT_BUTTON_HEIGHT,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  link: { borderWidth: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  text: { fontSize: FONT.button, fontWeight: '700', textAlign: 'center' },
  compactText: { fontSize: FONT.body },
  disabled: { opacity: 0.5 },
});
