import React from 'react';
import { StyleSheet, View } from 'react-native';
import Text from './AppText';
import { COLORS, FONT, RADIUS, SPACING } from '../models/theme';
import { InspectionStats } from '../services/StorageService';

/** The three inspection counts. `compact` is for screens where they are not the main thing. */
export default function StatTiles({ stats, compact = false }: { stats: InspectionStats; compact?: boolean }) {
  return (
    <View style={styles.row}>
      {[
        { value: stats.total, label: 'Total' },
        { value: stats.thisMonth, label: 'This Month' },
        { value: stats.thisWeek, label: 'This Week' },
      ].map(({ value, label }) => (
        <View key={label} style={[styles.tile, compact && styles.tileCompact]}>
          <Text style={[styles.number, compact && styles.numberCompact]}>{value}</Text>
          <Text chrome style={[styles.label, compact && styles.labelCompact]}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACING.md },
  tile: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: SPACING.lg,
    paddingHorizontal: SPACING.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileCompact: { paddingVertical: SPACING.md, justifyContent: 'flex-start' },
  number: { fontSize: FONT.display, fontWeight: '800', color: COLORS.primary },
  numberCompact: { fontSize: FONT.display - 4 },
  label: { fontSize: FONT.small, fontWeight: '600', color: COLORS.textMuted, textAlign: 'center', marginTop: 2 },
  labelCompact: { marginTop: 0 },
});
