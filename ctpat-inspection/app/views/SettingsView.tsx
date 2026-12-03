import { useFocusEffect } from "expo-router";
import React, { useState } from "react";
import { Alert, StyleSheet, Switch, TextInput, TouchableOpacity, View } from "react-native";
import Text from "../components/AppText";
import AsyncStorage from "@react-native-async-storage/async-storage";
import SettingsService, { AppSettings, DEFAULT_SETTINGS } from "../services/SettingsService";
import AppHeader from "../components/AppHeader";
import { COLORS, FONT, INPUT_HEIGHT, MIN_TOUCH_TARGET, RADIUS, SPACING } from "../models/theme";
import AppButton from "../components/AppButton";
import ConnectionStatusBox from "../components/ConnectionStatusBox";
import useConnectionStatus from "../components/useConnectionStatus";
import Icon, { IconName } from "../components/Icon";
import KeyboardAwareScrollView from "../components/KeyboardAwareScrollView";
import ApiService from "../services/ApiService";
import SupabaseAuthService from "../services/SupabaseAuthService";
import MailConnectService, { PROVIDER_NAMES, describeOutcome } from "../services/MailConnectService";
import type { MailConnectionStatus, MailProvider } from "../services/ApiService";

const APP_VERSION = "1.0.0";

export default function SettingsView() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [isSaving, setIsSaving] = useState(false);
  const [editingEmail, setEditingEmail] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const { status: connection, recheck: checkBackendStatus } = useConnectionStatus();
  const [userEmail, setUserEmail] = useState<string | null>(null);
  // null = the server does not offer "send from my own email"; undefined = still loading.
  const [mail, setMail] = useState<MailConnectionStatus | null | undefined>(undefined);
  const [mailBusy, setMailBusy] = useState(false);

  // Load settings from AsyncStorage on mount
  useFocusEffect(
    React.useCallback(() => {
      loadSettings();
      loadAuthInfo();
      loadMailConnection();
    }, [])
  );

  const loadSettings = async () => {
    setSettings(await SettingsService.load());
  };

  const loadAuthInfo = async () => {
    try {
      const session = await SupabaseAuthService.getSession();
      setUserEmail(session?.user?.email ?? null);
    } catch (error) {
      console.error("Error loading auth info:", error);
    }
  };

  const loadMailConnection = async () => {
    try {
      setMail(await MailConnectService.status());
    } catch (error) {
      // Offline or server asleep: hide the section rather than show something wrong.
      console.warn("Could not load the email connection:", error);
      setMail(null);
    }
  };

  const handleConnectMail = async (provider: MailProvider) => {
    setMailBusy(true);
    try {
      const outcome = await MailConnectService.connect(provider);
      if (outcome !== "cancelled") {
        const { title, text } = describeOutcome(outcome, provider);
        Alert.alert(title, text);
      }
    } catch (error: any) {
      Alert.alert("Could not connect", error.message || "Please try again.");
    } finally {
      await loadMailConnection();
      setMailBusy(false);
    }
  };

  const handleDisconnectMail = () => {
    const name = mail?.connection ? PROVIDER_NAMES[mail.connection.provider] : "email";
    Alert.alert(
      `Disconnect ${name}?`,
      "Reports will be sent from the CTPAT Inspections account again, with replies going to you.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Disconnect",
          style: "destructive",
          onPress: async () => {
            setMailBusy(true);
            try {
              await MailConnectService.disconnect();
            } catch (error: any) {
              Alert.alert("Could not disconnect", error.message || "Please try again.");
            } finally {
              await loadMailConnection();
              setMailBusy(false);
            }
          },
        },
      ]
    );
  };

  /** The "Connect" buttons that fit the user's sign-in address. */
  const connectButtons = (status: MailConnectionStatus) => {
    const fitting =
      status.suggested === "google" || status.suggested === "microsoft"
        ? status.providers.filter((provider) => provider === status.suggested)
        : status.suggested === "unknown"
        ? status.providers
        : [];
    return fitting.map((provider) => (
      <AppButton
        key={provider}
        title={mailBusy ? "Opening…" : `Connect ${PROVIDER_NAMES[provider]}`}
        icon={provider === "google" ? "gmail" : "microsoft-outlook"}
        onPress={() => handleConnectMail(provider)}
        disabled={mailBusy}
      />
    ));
  };

  const renderMailSection = () => {
    if (!mail || mail.providers.length === 0) return null;
    const { connection } = mail;
    const buttons = connectButtons(mail);

    return (
      <View style={styles.section}>
        <SectionTitle icon="email-fast-outline" title="Send Reports From" />
        {connection?.status === "active" ? (
          <>
            <Text style={styles.label}>Your {PROVIDER_NAMES[connection.provider]}</Text>
            <Text style={styles.userEmail}>{connection.email}</Text>
            <Text style={styles.settingDescription}>
              Reports you send come from this address and appear in its Sent folder.
            </Text>
            <AppButton title="Disconnect" icon="link-variant-off" variant="dangerOutline" onPress={handleDisconnectMail} disabled={mailBusy} />
          </>
        ) : (
          <>
            {connection?.status === "revoked" && (
              <View style={styles.warningBox}>
                <Icon name="alert-outline" size={26} color={COLORS.warningText} />
                <Text style={styles.warningText}>
                  {`Your ${PROVIDER_NAMES[connection.provider]} connection stopped working. Reports come from the app's account until you reconnect.`}
                </Text>
              </View>
            )}
            <Text style={styles.label}>CTPAT Inspections account</Text>
            <Text style={styles.settingDescription}>
              Reports show your name, and replies go to {userEmail ?? "your email"}.
            </Text>
            {buttons.length > 0 ? (
              <>
                <Text style={styles.settingDescription}>Connect your email once to send reports from your own address.</Text>
                {buttons}
              </>
            ) : (
              <Text style={styles.settingDescription}>
                {`Your email provider cannot be connected. Reports come from the app's account with replies going to you.`}
              </Text>
            )}
          </>
        )}
      </View>
    );
  };

  const handleSignOut = () => {
    Alert.alert("Sign Out", "Are you sure you want to sign out?", [
      { text: "Cancel", onPress: () => {} },
      {
        text: "Sign Out",
        onPress: async () => {
          // The root layout shows the login screen as soon as the session ends.
          await SupabaseAuthService.signOut();
        },
      },
    ]);
  };

  const saveSettings = async () => {
    setIsSaving(true);
    try {
      // Typed values are saved trimmed, as they will be used on the forms.
      setSettings(
        await SettingsService.update({
          ctpatReceiverEmail: settings.ctpatReceiverEmail.trim(),
          inspectorName: settings.inspectorName.trim(),
          companyName: settings.companyName.trim(),
        })
      );
      Alert.alert("Saved", "New inspections will use these details.");
      setEditingEmail(false);
    } catch (error) {
      Alert.alert("Error", "Failed to save settings. Please try again.");
      console.error("Error saving settings:", error);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSettingChange = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const handleSaveBackendUrl = async () => {
    const url = settings.backendUrl?.trim();
    if (!url) {
      Alert.alert("Error", "Please enter a backend URL");
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      Alert.alert("Error", "URL must start with http:// or https://");
      return;
    }

    try {
      ApiService.setBaseUrl(url);
      setSettings(await SettingsService.update({ backendUrl: url }));
      await checkBackendStatus();
      Alert.alert("Success", "Backend URL updated");
    } catch (error) {
      Alert.alert("Error", "Failed to save backend URL");
    }
  };

  const handleResetBackendUrl = async () => {
    try {
      const defaultUrl = ApiService.getDefaultBaseUrl();
      ApiService.setBaseUrl(defaultUrl);
      setSettings(await SettingsService.update({ backendUrl: "" }));
      await checkBackendStatus();
      Alert.alert("Success", `Backend URL reset to default (${defaultUrl})`);
    } catch (error) {
      Alert.alert("Error", "Failed to reset backend URL");
    }
  };

  const validateEmail = (email: string): boolean => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  };

  const handleSaveEmail = () => {
    // Empty is allowed: then every inspection asks for the address.
    const email = settings.ctpatReceiverEmail.trim();
    if (email && !validateEmail(email)) {
      Alert.alert("Error", "Please enter a valid email address");
      return;
    }

    saveSettings();
  };

  const handleClearAppData = () => {
    Alert.alert(
      "Clear All Data",
      "This will delete all app data, inspections, and settings. This cannot be undone.",
      [
        { text: "Cancel", onPress: () => {} },
        {
          text: "Clear",
          onPress: async () => {
            try {
              await AsyncStorage.clear();
              SettingsService.reset();
              await SupabaseAuthService.signOut();
              Alert.alert("Success", "App data cleared. Please restart the app.");
            } catch (error) {
              Alert.alert("Error", "Failed to clear app data");
            }
          },
        },
      ]
    );
  };

  const handleExportLogs = async () => {
    try {
      const logs = await ApiService.exportLogs();
      const logsText = JSON.stringify(logs, null, 2);
      Alert.alert(
        "Logs Exported",
        logsText.substring(0, 500) + "\n...(see console for full logs)"
      );
      console.log("📋 EXPORTED LOGS:", logs);
    } catch (error) {
      Alert.alert("Error", "Failed to export logs");
    }
  };

  const handleViewRequestStats = async () => {
    try {
      const stats = await ApiService.getRequestStats();
      Alert.alert(
        "Request Statistics",
        `Total Requests: ${stats.totalRequests}\nLogged: ${stats.totalLogs}\nAvg Duration: ${stats.avgDuration}ms`
      );
    } catch (error) {
      Alert.alert("Error", "Failed to get request stats");
    }
  };

  // A switch takes effect at once; there is no Save button for it.
  const handleToggle = async (key: "notificationsEnabled", value: boolean) => {
    handleSettingChange(key, value);
    try {
      await SettingsService.update({ [key]: value });
    } catch (error) {
      console.error("Could not save the setting:", error);
      handleSettingChange(key, !value);
      Alert.alert("Error", "Could not save the setting. Please try again.");
    }
  };

  const toggleRow = (key: "notificationsEnabled", label: string, description: string) => (
    <View style={styles.settingItem}>
      <View style={styles.settingTextContainer}>
        <Text style={styles.settingLabel}>{label}</Text>
        <Text style={styles.settingDescription}>{description}</Text>
      </View>
      <Switch
        value={settings[key]}
        onValueChange={(value) => handleToggle(key, value)}
        trackColor={{ false: COLORS.border, true: COLORS.success }}
        thumbColor="#fff"
        accessibilityLabel={label}
        style={styles.switch}
      />
    </View>
  );


  return (
    <View style={styles.container}>
      <AppHeader title="Settings" />

      <KeyboardAwareScrollView style={styles.content} contentContainerStyle={styles.contentInner}>
        {/* Account */}
        <View style={styles.section}>
          <SectionTitle icon="account-circle-outline" title="Account" />
          {userEmail && (
            <>
              <Text style={styles.label}>Signed in as</Text>
              <Text style={styles.userEmail}>{userEmail}</Text>
            </>
          )}
          <AppButton title="Sign Out" icon="logout" variant="dangerOutline" onPress={handleSignOut} />
        </View>

        {renderMailSection()}

        {/* Connection */}
        <View style={styles.section}>
          <SectionTitle icon="wifi" title="Connection" />
          <ConnectionStatusBox status={connection} />
          <AppButton title="Check Connection" icon="refresh" variant="secondary" onPress={checkBackendStatus} disabled={connection === "checking"} />
        </View>

        {/* Inspector Information */}
        <View style={styles.section}>
          <SectionTitle icon="card-account-details-outline" title="Inspector Information" />

          <View style={styles.formGroup}>
            <Text style={styles.label}>Inspector Name</Text>
            <Text style={styles.settingDescription}>Filled in on the name lines of every new inspection.</Text>
            <TextInput
              style={styles.input}
              placeholder="Enter your full name"
              autoCapitalize="words"
              placeholderTextColor={COLORS.textMuted}
              value={settings.inspectorName}
              onChangeText={(text) => handleSettingChange("inspectorName", text)}
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Company Name</Text>
            <Text style={styles.settingDescription}>Shown in the report email and in history.</Text>
            <TextInput
              style={styles.input}
              placeholder="Enter company name"
              placeholderTextColor={COLORS.textMuted}
              value={settings.companyName}
              onChangeText={(text) => handleSettingChange("companyName", text)}
            />
          </View>

          <AppButton
            title={isSaving ? "Saving..." : "Save Inspector Information"}
            icon="content-save-outline"
            onPress={saveSettings}
            disabled={isSaving}
          />
        </View>

        {/* CTPAT Email Configuration */}
        <View style={styles.section}>
          <SectionTitle icon="email-outline" title="Default Report Email" />
          <Text style={styles.settingDescription}>
            Every new inspection is emailed here. You can still change it on each inspection.
          </Text>

          {editingEmail ? (
            <>
              <View style={styles.formGroup}>
                <Text style={styles.label}>Report email address</Text>
                <TextInput
                  style={styles.input}
                  placeholder="example@ctpat.gov"
                  placeholderTextColor={COLORS.textMuted}
                  value={settings.ctpatReceiverEmail}
                  onChangeText={(text) => handleSettingChange("ctpatReceiverEmail", text)}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
              </View>
              <View style={styles.buttonRow}>
                <AppButton
                  title={isSaving ? "Saving..." : "Save Email"}
                  icon="check"
                  onPress={handleSaveEmail}
                  disabled={isSaving}
                  style={styles.rowButton}
                />
                <AppButton title="Cancel" variant="secondary" onPress={() => setEditingEmail(false)} style={styles.rowButton} />
              </View>
            </>
          ) : (
            <>
              {settings.ctpatReceiverEmail ? (
                <>
                  <Text style={styles.label}>Current Email</Text>
                  <Text style={styles.userEmail}>{settings.ctpatReceiverEmail}</Text>
                </>
              ) : (
                <Text style={styles.settingDescription}>None set: each inspection asks for the address.</Text>
              )}
              <AppButton
                title={settings.ctpatReceiverEmail ? "Edit Email" : "Add Email"}
                icon="pencil-outline"
                variant="secondary"
                onPress={() => setEditingEmail(true)}
              />
            </>
          )}
        </View>

        {/* General Settings */}
        <View style={styles.section}>
          <SectionTitle icon="tune-variant" title="General Settings" />
          {toggleRow(
            "notificationsEnabled",
            "Sending updates",
            "Show a message when an inspection is sent or the signal returns. Problems are always shown."
          )}
          <View style={styles.noteRow}>
            <Icon name="content-save-check-outline" size={26} color={COLORS.success} />
            <Text style={styles.noteText}>Unfinished inspections are saved on this phone automatically.</Text>
          </View>
        </View>

        {/* Advanced: only needed by whoever sets the app up, so it starts folded away. */}
        <View style={styles.section}>
          <TouchableOpacity
            style={styles.advancedToggle}
            onPress={() => setShowAdvanced((shown) => !shown)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showAdvanced }}
          >
            <Icon name="wrench-outline" size={28} color={COLORS.text} />
            <Text style={styles.sectionTitle}>Advanced</Text>
            <Icon name={showAdvanced ? "chevron-up" : "chevron-down"} size={32} color={COLORS.text} />
          </TouchableOpacity>

          {showAdvanced && (
            <View style={styles.advanced}>
              <Text style={styles.settingDescription}>For whoever sets up the app. Drivers do not need these.</Text>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Backend URL</Text>
                <TextInput
                  style={styles.input}
                  placeholder={ApiService.getBaseUrl()}
                  placeholderTextColor={COLORS.textMuted}
                  value={settings.backendUrl}
                  onChangeText={(text) => handleSettingChange("backendUrl", text)}
                  keyboardType="url"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
              <View style={styles.buttonRow}>
                <AppButton compact title="Save Backend URL" icon="content-save-outline" onPress={handleSaveBackendUrl} style={styles.rowButton} />
                <AppButton compact title="Reset to Default" icon="restore" variant="secondary" onPress={handleResetBackendUrl} style={styles.rowButton} />
              </View>

              <Text style={[styles.label, styles.subheading]}>Debugging Tools</Text>
              <AppButton compact title="View Request Stats" icon="chart-box-outline" variant="secondary" onPress={handleViewRequestStats} />
              <AppButton compact title="Export Request Logs" icon="text-box-outline" variant="secondary" onPress={handleExportLogs} />
              <AppButton compact title="Clear Request Logs" icon="broom" variant="secondary" onPress={() => ApiService.clearLogs()} />

              <Text style={[styles.label, styles.subheading]}>Danger Zone</Text>
              <AppButton title="Clear All App Data" icon="delete-forever-outline" variant="danger" onPress={handleClearAppData} />
            </View>
          )}
        </View>

        {/* About */}
        <View style={styles.section}>
          <SectionTitle icon="information-outline" title="About" />
          <Text style={styles.aboutText}>CTPAT Inspection and Signoff App</Text>
          <Text style={styles.settingDescription}>Version {APP_VERSION}</Text>
          <Text style={styles.settingDescription}>
            This app helps streamline the CTPAT inspection process for trucks and trailers.
          </Text>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

function SectionTitle({ icon, title }: { icon: IconName; title: string }) {
  return (
    <View style={styles.sectionHeader}>
      <Icon name={icon} size={28} color={COLORS.primary} />
      <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: { flex: 1 },
  contentInner: { paddingTop: SPACING.lg },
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
  sectionTitle: {
    flex: 1,
    fontSize: FONT.heading,
    fontWeight: "800",
    color: COLORS.text,
  },
  subheading: { marginTop: SPACING.md },
  label: {
    fontSize: FONT.body,
    fontWeight: "700",
    color: COLORS.text,
  },
  userEmail: {
    fontSize: FONT.body,
    color: COLORS.textMuted,
    marginTop: -6,
  },
  formGroup: { gap: 8 },
  input: {
    minHeight: INPUT_HEIGHT,
    borderWidth: 2,
    borderColor: COLORS.border,
    borderRadius: RADIUS,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: FONT.input,
    color: COLORS.text,
    backgroundColor: COLORS.surface,
  },
  buttonRow: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.md },
  rowButton: { flexGrow: 1, flexBasis: 150 },
  settingItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    minHeight: MIN_TOUCH_TARGET + 16,
    paddingVertical: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  settingTextContainer: { flex: 1 },
  settingLabel: { fontSize: FONT.body, fontWeight: "700", color: COLORS.text },
  settingDescription: { fontSize: FONT.small, color: COLORS.textMuted, marginTop: 2 },
  // Android's switch is small; enlarge it so it is easy to hit.
  switch: { transform: [{ scale: 1.3 }], marginRight: 8 },
  advancedToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: MIN_TOUCH_TARGET + 8,
  },
  advanced: { gap: SPACING.md },
  noteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  noteText: { flex: 1, fontSize: FONT.small, color: COLORS.text },
  warningBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningSoft,
  },
  warningText: { flex: 1, fontSize: FONT.small, color: COLORS.warningText },
  aboutText: { fontSize: FONT.body, fontWeight: "700", color: COLORS.text },
});
