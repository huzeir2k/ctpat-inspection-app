import React from 'react';
import { StyleSheet, View } from 'react-native';
import Text from './AppText';
import { COLORS, FONT } from '../models/theme';

/** A thin line with a word in the middle, e.g. "or sign up with email". */
export default function AuthDivider({ label }: { label: string }) {
  return (
    <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.line} />
      <Text style={styles.label}>{label}</Text>
      <View style={styles.line} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', marginTop: 24 },
  line: { flex: 1, height: 1, backgroundColor: COLORS.border },
  label: { marginHorizontal: 12, color: COLORS.textMuted, fontSize: FONT.small },
});
