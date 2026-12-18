import { useFocusEffect } from "expo-router";
import React, { useCallback, useState } from "react";
import { Alert, StyleSheet, Switch, View } from "react-native";
import AppButton from "../components/AppButton";
import AppHeader from "../components/AppHeader";
import Text from "../components/AppText";
import ConnectionStatusBox from "../components/ConnectionStatusBox";
import Icon from "../components/Icon";
import KeyboardAwareScrollView from "../components/KeyboardAwareScrollView";
import AccountSection from "../components/settings/AccountSection";
import AdvancedSection from "../components/settings/AdvancedSection";
import ReportEmailSection from "../components/settings/ReportEmailSection";
import SettingsSection, { SettingsField, settingsStyles } from "../components/settings/SettingsSection";
import useConnectionStatus from "../components/useConnectionStatus";
import { COLORS, FONT, MIN_TOUCH_TARGET, SPACING } from "../models/theme";
import SettingsService, { AppSettings, DEFAULT_SETTINGS } from "../services/SettingsService";

const APP_VERSION = "1.0.0";
const UPDATES_LABEL = "Sending updates";

export default function SettingsView() {
  // What is on the screen, including text that was typed but not saved yet.
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [isSaving, setIsSaving] = useState(false);
  const { status: connection, recheck } = useConnectionStatus();

  useFocusEffect(
    useCallback(() => {
      SettingsService.load().then(setSettings);
    }, [])
  );

  const change = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) =>
    setSettings((current) => ({ ...current, [key]: value }));

  /** Saves the typed values, trimmed as they will be used on the forms. */
  const save = async (): Promise<boolean> => {
    setIsSaving(true);
    try {
      setSettings(
        await SettingsService.update({
          ctpatReceiverEmail: settings.ctpatReceiverEmail.trim(),
          inspectorName: settings.inspectorName.trim(),
          companyName: settings.companyName.trim(),
        })
      );
      Alert.alert("Saved", "New inspections will use these details.");
      return true;
    } catch (error) {
      Alert.alert("Error", "Failed to save settings. Please try again.");
      console.error("Error saving settings:", error);
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  // The switch takes effect at once; there is no Save button for it.
  const toggleUpdates = async (value: boolean) => {
    change("notificationsEnabled", value);
    try {
      await SettingsService.update({ notificationsEnabled: value });
    } catch (error) {
      console.error("Could not save the setting:", error);
      change("notificationsEnabled", !value);
      Alert.alert("Error", "Could not save the setting. Please try again.");
    }
  };

  return (
    <View style={styles.container}>
      <AppHeader title="Settings" />

      <KeyboardAwareScrollView style={styles.content} contentContainerStyle={styles.contentInner}>
        <AccountSection />

        <SettingsSection icon="wifi" title="Connection">
          <ConnectionStatusBox status={connection} />
          <AppButton title="Check Connection" icon="refresh" variant="secondary" onPress={recheck} disabled={connection === "checking"} />
        </SettingsSection>

        <SettingsSection icon="card-account-details-outline" title="Inspector Information">
          <SettingsField
            label="Inspector Name"
            hint="Filled in on the name lines of every new inspection."
            placeholder="Enter your full name"
            autoCapitalize="words"
            value={settings.inspectorName}
            onChangeText={(text) => change("inspectorName", text)}
          />
          <SettingsField
            label="Company Name"
            hint="Shown in the report email and in history."
            placeholder="Enter company name"
            value={settings.companyName}
            onChangeText={(text) => change("companyName", text)}
          />
          <AppButton
            title={isSaving ? "Saving..." : "Save Inspector Information"}
            icon="content-save-outline"
            onPress={save}
            disabled={isSaving}
          />
        </SettingsSection>

        <ReportEmailSection
          email={settings.ctpatReceiverEmail}
          onChange={(email) => change("ctpatReceiverEmail", email)}
          onSave={save}
          isSaving={isSaving}
        />

        <SettingsSection icon="tune-variant" title="General Settings">
          <View style={[styles.row, styles.switchRow]}>
            <View style={styles.switchText}>
              <Text style={settingsStyles.label}>{UPDATES_LABEL}</Text>
              <Text style={settingsStyles.description}>
                Show a message when an inspection is sent or the signal returns. Problems are always shown.
              </Text>
            </View>
            <Switch
              value={settings.notificationsEnabled}
              onValueChange={toggleUpdates}
              trackColor={{ false: COLORS.border, true: COLORS.success }}
              thumbColor="#fff"
              accessibilityLabel={UPDATES_LABEL}
              style={styles.switch}
            />
          </View>
          <View style={styles.row}>
            <Icon name="content-save-check-outline" size={26} color={COLORS.success} />
            <Text style={styles.noteText}>Unfinished inspections are saved on this phone automatically.</Text>
          </View>
        </SettingsSection>

        <AdvancedSection
          backendUrl={settings.backendUrl}
          onChangeBackendUrl={(url) => change("backendUrl", url)}
          recheckConnection={recheck}
        />

        <SettingsSection icon="information-outline" title="About">
          <Text style={settingsStyles.label}>CTPAT Inspection and Signoff App</Text>
          <Text style={settingsStyles.description}>Version {APP_VERSION}</Text>
          <Text style={settingsStyles.description}>
            This app helps streamline the CTPAT inspection process for trucks and trailers.
          </Text>
        </SettingsSection>
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { flex: 1 },
  contentInner: { paddingTop: SPACING.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  switchRow: { minHeight: MIN_TOUCH_TARGET + 16, paddingBottom: SPACING.sm },
  switchText: { flex: 1 },
  // Android's switch is small; enlarge it so it is easy to hit.
  switch: { transform: [{ scale: 1.3 }], marginRight: 8 },
  noteText: { flex: 1, fontSize: FONT.small, color: COLORS.text },
});
