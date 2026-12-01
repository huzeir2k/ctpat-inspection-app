import React, { useState } from 'react';
import { FlatList, Modal, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from './AppText';
import Icon from './Icon';
import { FormDefinition } from '../models/InspectionForm';
import { BUTTON_HEIGHT, COLORS, FONT, RADIUS } from '../models/theme';

interface FormTypePickerProps {
  forms: FormDefinition[];
  selectedFormId: string | null;
  onSelect: (formId: string) => void;
}

/** Dropdown for choosing which CTPAT inspection form to fill in. */
export default function FormTypePicker({ forms, selectedFormId, onSelect }: FormTypePickerProps) {
  const [open, setOpen] = useState(false);
  const selected = forms.find((form) => form.id === selectedFormId);

  return (
    <>
      <Text style={styles.label}>Inspection Type</Text>
      <TouchableOpacity
        style={styles.dropdown}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Choose inspection type"
      >
        <Icon name="clipboard-list-outline" size={28} color={COLORS.primary} />
        <Text style={selected ? styles.value : styles.placeholder}>
          {selected ? selected.label : 'Select an inspection form...'}
        </Text>
        <Icon name="chevron-down" size={32} color={COLORS.primary} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={styles.backdrop}
          activeOpacity={1}
          onPress={() => setOpen(false)}
        >
          <View style={styles.sheet}>
            <Text chrome style={styles.sheetTitle}>Choose Inspection Type</Text>
            <FlatList
              data={forms}
              keyExtractor={(form) => form.id}
              renderItem={({ item }) => (
                <TouchableOpacity accessibilityRole="button"
                  style={[styles.option, item.id === selectedFormId && styles.optionSelected]}
                  onPress={() => {
                    setOpen(false);
                    onSelect(item.id);
                  }}
                >
                  <Icon name="truck-outline" size={30} color={COLORS.primary} />
                  <View style={styles.optionText}>
                    <Text style={styles.optionLabel}>{item.label}</Text>
                    <Text style={styles.optionCount}>{item.checklist.length} checklist items</Text>
                  </View>
                  {item.id === selectedFormId ? <Icon name="check" size={28} color={COLORS.primary} /> : null}
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: FONT.body, fontWeight: '700', color: COLORS.text, marginBottom: 8 },
  dropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.primary,
    borderRadius: RADIUS,
    minHeight: BUTTON_HEIGHT + 4,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  // flex: 1 lets a long form name wrap instead of pushing the arrow off the edge.
  value: { flex: 1, fontSize: FONT.input, fontWeight: '700', color: COLORS.text },
  placeholder: { flex: 1, fontSize: FONT.input, color: COLORS.textMuted },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 16,
  },
  // A centred dialog, never wider than a phone's width, even on an unfolded foldable.
  sheet: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 16, maxHeight: '85%', width: '100%', maxWidth: 560, alignSelf: 'center' },
  sheetTitle: { fontSize: FONT.heading, fontWeight: '800', marginBottom: 12, color: COLORS.text },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 72,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: RADIUS,
    borderWidth: 2,
    borderColor: 'transparent',
    marginBottom: 6,
  },
  optionSelected: { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary },
  optionText: { flex: 1 },
  optionLabel: { fontSize: FONT.body + 1, fontWeight: '700', color: COLORS.text },
  optionCount: { fontSize: FONT.small, color: COLORS.textMuted, marginTop: 2 },
});
