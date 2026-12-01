import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from './AppText';
import Icon from './Icon';
import { ChecklistItem } from '../models/InspectionForm';
import { COLORS, FONT, RADIUS } from '../models/theme';

interface ChecklistSectionProps {
  items: ChecklistItem[];
  checked: Record<string, boolean>;
  onToggle: (itemId: string) => void;
}

/** The list of inspection points, each ticked once the inspector has checked it. */
export default function ChecklistSection({ items, checked, onToggle }: ChecklistSectionProps) {
  return (
    <View>
      {items.map((item, index) => {
        const isChecked = checked[item.id] === true;
        return (
          <TouchableOpacity
            key={item.id}
            style={[styles.item, isChecked && styles.itemChecked]}
            onPress={() => onToggle(item.id)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isChecked }}
            aria-checked={isChecked}
          >
            <View style={[styles.box, isChecked && styles.boxChecked]}>
              {isChecked && <Icon name="check-bold" size={28} color="#fff" />}
            </View>
            <View style={styles.text}>
              <Text style={styles.label}>
                {index + 1}. {item.label}
              </Text>
              {item.description ? <Text style={styles.description}>{item.description}</Text> : null}
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS,
    minHeight: 72,
    padding: 16,
    marginBottom: 12,
    borderWidth: 2,
    borderColor: COLORS.border,
  },
  itemChecked: { borderColor: COLORS.success, backgroundColor: COLORS.successSoft },
  // The whole row is the tap target; the box shows the state at a glance.
  box: {
    width: 40,
    height: 40,
    borderRadius: 8,
    borderWidth: 3,
    borderColor: COLORS.textMuted,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
    flexShrink: 0,
  },
  boxChecked: { backgroundColor: COLORS.success, borderColor: COLORS.success },
  text: { flex: 1 },
  label: { fontSize: FONT.body + 1, fontWeight: '700', color: COLORS.text },
  description: { fontSize: FONT.small, color: COLORS.textMuted, marginTop: 4 },
});
