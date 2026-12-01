import { useFocusEffect, useRouter } from "expo-router";
import React, { useState } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import AppButton from "../components/AppButton";
import Icon from "../components/Icon";
import { BUTTON_HEIGHT, COLORS, FONT, RADIUS, SPACING } from "../models/theme";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import ScreenScroll from "../components/ScreenScroll";
import Text from "../components/AppText";
import useOutbox from "../components/useOutbox";
import ApiService from "../services/ApiService";
import StorageService from "../services/StorageService";

export default function HomeView() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [stats, setStats] = useState({
    totalInspections: 0,
    thisMonth: 0,
    thisWeek: 0,
  });
  const [backendStatus, setBackendStatus] = useState<'checking' | 'connected' | 'offline'>('checking');
  const outbox = useOutbox();

  useFocusEffect(
    React.useCallback(() => {
      loadStats();
    }, [])
  );

  const loadStats = async () => {
    try {
      setBackendStatus('checking');
      
      // Try backend first
      if (ApiService.isAuthenticated()) {
        try {
          const response = await ApiService.getStatistics();
          if (response.success) {
            setStats({
              totalInspections: response.data.total,
              thisMonth: response.data.thisMonth,
              thisWeek: response.data.thisWeek,
            });
            setBackendStatus('connected');
            console.log('✓ Loaded statistics from backend');
            return;
          }
        } catch (error) {
          console.warn('⚠️  Backend stats fetch failed, using local data');
        }
      }

      // Fallback to local storage
      setBackendStatus('offline');
      const localStats = await StorageService.getInspectionStats();
      setStats(localStats);
      console.log('✓ Loaded statistics from local storage');
    } catch (error) {
      console.error('Error loading stats:', error);
      setBackendStatus('offline');
    }
  };

  const status = {
    connected: { icon: 'wifi' as const, color: COLORS.success, background: COLORS.successSoft, text: 'Online' },
    offline: {
      icon: 'wifi-off' as const,
      color: COLORS.warningText,
      background: COLORS.warningSoft,
      text: 'Offline: inspections are saved on this phone',
    },
    checking: { icon: 'wifi-sync' as const, color: COLORS.textMuted, background: COLORS.surface, text: 'Checking connection…' },
  }[backendStatus];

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

            <View style={[styles.status, { backgroundColor: status.background, borderColor: status.color }]} accessibilityLiveRegion="polite">
              <Icon name={status.icon} size={26} color={status.color} />
              <Text style={[styles.statusText, { color: status.color }]}>{status.text}</Text>
            </View>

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

          <View style={styles.statsContainer}>
            {[
              { value: stats.totalInspections, label: "Total" },
              { value: stats.thisMonth, label: "This Month" },
              { value: stats.thisWeek, label: "This Week" },
            ].map((stat) => (
              <View key={stat.label} style={styles.statCard}>
                <Text style={styles.statNumber}>{stat.value}</Text>
                <Text chrome style={styles.statLabel}>{stat.label}</Text>
              </View>
            ))}
          </View>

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
  status: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 2,
    borderRadius: RADIUS,
    paddingVertical: 10,
    paddingHorizontal: 16,
    marginTop: SPACING.sm,
  },
  statusText: { flexShrink: 1, fontSize: FONT.body, fontWeight: "700" },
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
  statsContainer: {
    flexDirection: "row",
    gap: SPACING.md,
  },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: SPACING.lg,
    paddingHorizontal: SPACING.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  statNumber: { fontSize: FONT.display, fontWeight: "800", color: COLORS.primary },
  statLabel: { fontSize: FONT.small, fontWeight: "600", color: COLORS.textMuted, textAlign: "center", marginTop: 2 },
  buttonContainer: { gap: SPACING.md },
  bigButton: { minHeight: BUTTON_HEIGHT + 12 },
  authorLabel: { fontSize: FONT.small, color: COLORS.textMuted, textAlign: "center" },
});
