import React from "react";
import { StyleSheet, TextInput, TextInputProps, View } from "react-native";
import Text from "../AppText";
import Icon, { IconName } from "../Icon";
import { COLORS, FONT, INPUT_STYLE, RADIUS, SPACING } from "../../models/theme";

/** One white card on the Settings screen. */
export default function SettingsSection({ icon, title, children }: { icon: IconName; title: string; children: React.ReactNode }) {
  return (
    <View style={settingsStyles.section}>
      <View style={settingsStyles.sectionHeader}>
        <Icon name={icon} size={28} color={COLORS.primary} />
        <Text style={settingsStyles.sectionTitle} accessibilityRole="header">{title}</Text>
      </View>
      {children}
    </View>
  );
}

/** A labelled text input, with an optional line of explanation. */
export function SettingsField({ label, hint, ...inputProps }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={settingsStyles.formGroup}>
      <Text style={settingsStyles.label}>{label}</Text>
      {hint && <Text style={settingsStyles.description}>{hint}</Text>}
      <TextInput style={INPUT_STYLE} placeholderTextColor={COLORS.textMuted} {...inputProps} />
    </View>
  );
}

export const settingsStyles = StyleSheet.create({
  section: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
    gap: SPACING.md,
  },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  sectionTitle: { flex: 1, fontSize: FONT.heading, fontWeight: "800", color: COLORS.text },
  label: { fontSize: FONT.body, fontWeight: "700", color: COLORS.text },
  /** A saved value shown under its label. */
  value: { fontSize: FONT.body, color: COLORS.textMuted, marginTop: -6 },
  description: { fontSize: FONT.small, color: COLORS.textMuted, marginTop: 2 },
  formGroup: { gap: 8 },
  buttonRow: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.md },
  rowButton: { flexGrow: 1, flexBasis: 150 },
});
