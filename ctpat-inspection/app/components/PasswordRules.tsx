import React from 'react';
import { StyleSheet, View } from 'react-native';
import Text from './AppText';
import { PASSWORD_RULES } from '../models/passwordRules';
import { COLORS, FONT } from '../models/theme';

/** Live checklist under a password field: each rule turns green as it is met. */
export default function PasswordRules({ password }: { password: string }) {
  return (
    <View style={styles.list} accessibilityLabel="Password requirements">
      {PASSWORD_RULES.map((rule) => {
        const met = rule.isMet(password);
        return (
          <Text key={rule.id} style={[styles.rule, met ? styles.met : styles.unmet]}>
            {met ? '✓' : '○'} {rule.label}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: 12, gap: 4 },
  rule: { fontSize: FONT.small },
  met: { color: COLORS.success, fontWeight: '700' },
  unmet: { color: COLORS.textMuted },
});
