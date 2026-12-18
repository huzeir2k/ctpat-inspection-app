import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useState } from "react";
import { Alert, StyleSheet, TouchableOpacity, View } from "react-native";
import AppButton from "../AppButton";
import Text from "../AppText";
import Icon from "../Icon";
import { SettingsField, settingsStyles } from "./SettingsSection";
import { COLORS, MIN_TOUCH_TARGET, SPACING } from "../../models/theme";
import ApiService from "../../services/ApiService";
import SettingsService from "../../services/SettingsService";
import SupabaseAuthService from "../../services/SupabaseAuthService";

const showRequestStats = () => {
  const { totalRequests, totalLogs, avgDuration } = ApiService.getRequestStats();
  Alert.alert(
    "Request Statistics",
    `Total Requests: ${totalRequests}\nLogged: ${totalLogs}\nAvg Duration: ${avgDuration}ms`
  );
};

const exportLogs = () => {
  const logs = ApiService.exportLogs();
  Alert.alert("Logs Exported", logs.substring(0, 500) + "\n...(see console for full logs)");
  console.log("📋 EXPORTED LOGS:", logs);
};

const confirmClearAppData = () => {
  Alert.alert(
    "Clear All Data",
    "This will delete all app data, inspections, and settings. This cannot be undone.",
    [
      { text: "Cancel" },
      {
        text: "Clear",
        onPress: async () => {
          try {
            await AsyncStorage.clear();
            SettingsService.reset();
            await SupabaseAuthService.signOut();
            Alert.alert("Success", "App data cleared. Please restart the app.");
          } catch (error) {
            console.error("Could not clear app data:", error);
            Alert.alert("Error", "Failed to clear app data");
          }
        },
      },
    ]
  );
};

interface Props {
  backendUrl: string;
  onChangeBackendUrl: (url: string) => void;
  recheckConnection: () => Promise<unknown>;
}

/** Only needed by whoever sets the app up, so it starts folded away. */
export default function AdvancedSection({ backendUrl, onChangeBackendUrl, recheckConnection }: Props) {
  const [isOpen, setIsOpen] = useState(false);

  /** Switches to a server and remembers it. `saved` is empty for the built-in one. */
  const switchServer = async (url: string, saved: string, doneMessage: string, failedMessage: string) => {
    try {
      ApiService.setBaseUrl(url);
      await SettingsService.update({ backendUrl: saved });
      onChangeBackendUrl(saved);
      await recheckConnection();
      Alert.alert("Success", doneMessage);
    } catch (error) {
      console.error(`${failedMessage}:`, error);
      Alert.alert("Error", failedMessage);
    }
  };

  const handleSaveUrl = () => {
    const url = backendUrl.trim();
    if (!url) {
      Alert.alert("Error", "Please enter a backend URL");
    } else if (!/^https?:\/\//i.test(url)) {
      Alert.alert("Error", "URL must start with http:// or https://");
    } else {
      switchServer(url, url, "Backend URL updated", "Failed to save backend URL");
    }
  };

  const handleResetUrl = () => {
    const url = ApiService.getDefaultBaseUrl();
    switchServer(url, "", `Backend URL reset to default (${url})`, "Failed to reset backend URL");
  };

  return (
    <View style={settingsStyles.section}>
      <TouchableOpacity
        style={styles.toggle}
        onPress={() => setIsOpen((open) => !open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
      >
        <Icon name="wrench-outline" size={28} color={COLORS.text} />
        <Text style={settingsStyles.sectionTitle}>Advanced</Text>
        <Icon name={isOpen ? "chevron-up" : "chevron-down"} size={32} color={COLORS.text} />
      </TouchableOpacity>

      {isOpen && (
        <View style={styles.content}>
          <Text style={settingsStyles.description}>For whoever sets up the app. Drivers do not need these.</Text>

          <SettingsField
            label="Backend URL"
            placeholder={ApiService.getBaseUrl()}
            value={backendUrl}
            onChangeText={onChangeBackendUrl}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <View style={settingsStyles.buttonRow}>
            <AppButton compact title="Save Backend URL" icon="content-save-outline" onPress={handleSaveUrl} style={settingsStyles.rowButton} />
            <AppButton compact title="Reset to Default" icon="restore" variant="secondary" onPress={handleResetUrl} style={settingsStyles.rowButton} />
          </View>

          <Text style={[settingsStyles.label, styles.subheading]}>Debugging Tools</Text>
          <AppButton compact title="View Request Stats" icon="chart-box-outline" variant="secondary" onPress={showRequestStats} />
          <AppButton compact title="Export Request Logs" icon="text-box-outline" variant="secondary" onPress={exportLogs} />
          <AppButton compact title="Clear Request Logs" icon="broom" variant="secondary" onPress={() => ApiService.clearLogs()} />

          <Text style={[settingsStyles.label, styles.subheading]}>Danger Zone</Text>
          <AppButton title="Clear All App Data" icon="delete-forever-outline" variant="danger" onPress={confirmClearAppData} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: MIN_TOUCH_TARGET + 8 },
  content: { gap: SPACING.md },
  subheading: { marginTop: SPACING.md },
});
