import { useFocusEffect, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import AppButton from "../components/AppButton";
import Icon from "../components/Icon";
import { BUTTON_HEIGHT, COLORS, FONT, RADIUS, SPACING } from "../models/theme";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import ScreenScroll from "../components/ScreenScroll";
import StatTiles from "../components/StatTiles";
import Text from "../components/AppText";
import useOutbox from "../components/useOutbox";
import ConnectionStatusBox from "../components/ConnectionStatusBox";
import useConnectionStatus from "../components/useConnectionStatus";
import ApiService from "../services/ApiService";
import StorageService, { NO_STATS } from "../services/StorageService";

export default function HomeView() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [stats, setStats] = useState(NO_STATS);
  const outbox = useOutbox();
  const { status: connection } = useConnectionStatus();

  useFocusEffect(
    React.useCallback(() => {
      loadStats();
    }, [])
  );

  // Once the server answers, show its numbers instead of this device's.
  useEffect(() => {
    if (connection === "online") loadStats();
  }, [connection]);

  // The connection status is checked separately (useConnectionStatus): failing to load the
  // numbers says nothing about whether the device is online.
  const loadStats = async () => {
    const response = await ApiService.getStatistics();
    setStats(response.success ? response.data : await StorageService.getInspectionStats());
  };

  const needsAttention = outbox.some((item) => item.status === "needs_attention");
  const plural = outbox.length === 1 ? "" : "s";

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />
      <ScreenScroll style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <View style={[styles.container, { paddingTop: insets.top + 24 }]}>
          <View style={styles.top}>
            <View style={styles.logo}>
              <Icon name="truck-check" size={56} color={COLORS.primary} />
            </View>
            <Text style={styles.title} accessibilityRole="header">CTPAT Inspection</Text>
            <Text style={styles.subtitle}>Inspection and sign-off</Text>

            <ConnectionStatusBox status={connection} />

            {outbox.length > 0 && (
              <TouchableOpacity
                accessibilityRole="button"
                style={[styles.outboxBanner, needsAttention && styles.outboxBannerAttention]}
                onPress={() => router.push("./history")}
              >
                <Icon
                  name={needsAttention ? "alert-circle" : "clock-outline"}
                  size={30}
                  color={needsAttention ? COLORS.danger : COLORS.warningText}
                />
                <Text style={[styles.outboxBannerText, needsAttention && styles.outboxBannerTextAttention]}>
                  {needsAttention
                    ? `${outbox.length} inspection${plural} not sent. Tap to review.`
                    : `${outbox.length} inspection${plural} waiting to send`}
                </Text>
                <Icon name="chevron-right" size={28} color={needsAttention ? COLORS.danger : COLORS.warningText} />
              </TouchableOpacity>
            )}
          </View>

          <StatTiles stats={stats} />

          <View style={styles.buttonContainer}>
            <AppButton title="Start Inspection" icon="clipboard-check-outline" onPress={() => router.push("./inspection")} style={styles.bigButton} />
            <AppButton title="View Inspection History" icon="history" variant="secondary" onPress={() => router.push("./history")} />
            <AppButton title="Settings" icon="cog-outline" variant="secondary" onPress={() => router.push("./settings")} />
          </View>

          <Text style={styles.authorLabel}>app created by Huzeir Kurpejovic.</Text>
        </View>
      </ScreenScroll>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  scroll: { flex: 1 },
  // Fills the window, so the buttons sit at the bottom on tall screens; scrolls on short ones.
  scrollContent: { flexGrow: 1 },
  container: {
    flexGrow: 1,
    paddingBottom: SPACING.lg,
    justifyContent: "space-between",
    gap: SPACING.xl,
  },
  top: { alignItems: "center", gap: SPACING.md },
  logo: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: COLORS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: FONT.title + 6,
    fontWeight: "800",
    textAlign: "center",
    color: COLORS.text,
  },
  subtitle: { fontSize: FONT.body, color: COLORS.textMuted, textAlign: "center", marginTop: -6 },
  outboxBanner: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: RADIUS,
    borderWidth: 2,
    backgroundColor: COLORS.warningSoft,
    borderColor: COLORS.warningBorder,
  },
  outboxBannerAttention: { backgroundColor: COLORS.dangerSoft, borderColor: COLORS.danger },
  outboxBannerText: { flex: 1, fontSize: FONT.body, fontWeight: "700", color: COLORS.warningText },
  outboxBannerTextAttention: { color: COLORS.danger },
  buttonContainer: { gap: SPACING.md },
  bigButton: { minHeight: BUTTON_HEIGHT + 12 },
  authorLabel: { fontSize: FONT.small, color: COLORS.textMuted, textAlign: "center" },
});
