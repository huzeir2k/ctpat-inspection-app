import React from 'react';
import { StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import Text from './AppText';
import Icon from './Icon';
import { COLORS, COMPACT_BUTTON_HEIGHT, FONT, INPUT_HEIGHT, RADIUS } from '../models/theme';
import { describeSignature, toSignatureValue } from '../models/signatureValue';
import { FieldValue, FormField, SignatureValue } from '../models/InspectionForm';
import SignatureCapture from './SignatureCapture';

interface DynamicFieldProps {
  field: FormField;
  value: FieldValue | undefined;
  onChange: (value: FieldValue) => void;
}

/** Renders one sign-off field of a form definition, whatever its type. */
export default function DynamicField({ field, value, onChange }: DynamicFieldProps) {
  const label = field.required ? `${field.label} *` : field.label;

  switch (field.type) {
    case 'boolean': {
      // A large Yes/No button instead of a small switch: easier to hit and to read in sunlight.
      const isOn = value === true;
      return (
        <View style={[styles.switchRow, isOn && styles.switchRowOn]}>
          <Text style={[styles.label, styles.switchLabel]}>{label}</Text>
          <TouchableOpacity
            style={[styles.toggle, isOn ? styles.toggleOn : styles.toggleOff]}
            onPress={() => onChange(!isOn)}
            accessibilityRole="switch"
            accessibilityLabel={field.label}
            accessibilityState={{ checked: isOn }}
            aria-checked={isOn}
          >
            <Icon name={isOn ? 'check-circle' : 'circle-outline'} size={26} color={isOn ? '#fff' : COLORS.textMuted} />
            <Text chrome style={[styles.toggleText, isOn && styles.toggleTextOn]}>{isOn ? 'Yes' : 'No'}</Text>
          </TouchableOpacity>
        </View>
      );
    }

    case 'choice':
      return (
        <View style={styles.group}>
          <Text style={styles.label}>{label}</Text>
          <View style={styles.choices}>
            {field.options?.map((option) => (
              <TouchableOpacity
                key={option.value}
                style={[styles.choice, value === option.value && styles.choiceSelected]}
                onPress={() => onChange(option.value)}
                accessibilityRole="radio"
                accessibilityState={{ selected: value === option.value }}
              >
                <Text chrome style={[styles.choiceText, value === option.value && styles.choiceTextSelected]}>
                  {option.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      );

    case 'signature': {
      const signature = typeof value === 'object' ? (value as SignatureValue) : null;
      return (
        <View style={styles.group}>
          <Text style={styles.label}>{label}</Text>
          {signature && (
            <View style={styles.signedBox}>
              <Text style={styles.signed}>✓ {describeSignature(signature)}</Text>
            </View>
          )}
          <SignatureCapture
            onSignatureSaved={(stored) => onChange(toSignatureValue(stored))}
          />
        </View>
      );
    }

    default:
      return (
        <View style={styles.group}>
          <Text style={styles.label}>{label}</Text>
          <TextInput
            style={styles.input}
            value={typeof value === 'string' ? value : ''}
            onChangeText={onChange}
            maxLength={field.maxLength}
            placeholder={field.type === 'date' ? 'MM/DD/YYYY' : field.type === 'time' ? 'HH:mm' : undefined}
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize={field.key.endsWith('Name') ? 'words' : field.type === 'text' ? 'characters' : 'none'}
            autoCorrect={false}
          />
        </View>
      );
  }
}

const styles = StyleSheet.create({
  group: { marginBottom: 20 },
  label: { fontSize: FONT.body, fontWeight: '700', color: COLORS.text, marginBottom: 8 },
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
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 16,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.border,
    borderRadius: RADIUS,
    padding: 16,
  },
  switchRowOn: { borderColor: COLORS.success, backgroundColor: COLORS.successSoft },
  switchLabel: { flex: 1, minWidth: 160, marginBottom: 0 },
  toggle: {
    minHeight: COMPACT_BUTTON_HEIGHT,
    minWidth: 104,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    borderRadius: RADIUS,
    borderWidth: 2,
  },
  toggleOn: { backgroundColor: COLORS.success, borderColor: COLORS.success },
  toggleOff: { backgroundColor: COLORS.surface, borderColor: COLORS.textMuted },
  toggleText: { fontSize: FONT.button, fontWeight: '700', color: COLORS.textMuted },
  toggleTextOn: { color: '#fff' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  choice: {
    minHeight: COMPACT_BUTTON_HEIGHT,
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: COLORS.primary,
    borderRadius: RADIUS,
    paddingVertical: 10,
    paddingHorizontal: 16,
    // A long option ("N/A – Domestic Transport Only") wraps instead of running off a narrow screen.
    maxWidth: '100%',
    backgroundColor: COLORS.surface,
  },
  choiceSelected: { backgroundColor: COLORS.primary },
  choiceText: { fontSize: FONT.body, color: COLORS.primary, fontWeight: '700', flexShrink: 1 },
  choiceTextSelected: { color: '#fff' },
  signedBox: {
    backgroundColor: COLORS.successSoft,
    borderRadius: RADIUS,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
  },
  signed: { fontSize: FONT.body, fontWeight: '700', color: COLORS.success },
});
