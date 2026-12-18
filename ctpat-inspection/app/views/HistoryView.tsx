import { useFocusEffect } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import AppButton from "../components/AppButton";
import AppHeader from "../components/AppHeader";
import Icon from "../components/Icon";
import Text from "../components/AppText";
import ContentWidth from "../components/ContentWidth";
import OutboxList from "../components/OutboxList";
import ScreenScroll from "../components/ScreenScroll";
import StatTiles from "../components/StatTiles";
import useOutbox from "../components/useOutbox";
import useScreenSize from "../components/useScreenSize";
import { COLORS, CONTENT_MAX_WIDTH, FONT, RADIUS, SPACING, WIDE_CONTENT_MAX_WIDTH } from "../models/theme";
import { getFormById } from "../models/InspectionForm";
import ApiService from "../services/ApiService";
import EmailService from "../services/EmailService";
import PdfService from "../services/PdfService";
import SettingsService from "../services/SettingsService";
import StorageService, { HistoryEntry, NO_STATS } from "../services/StorageService";

function DetailRow({ label, value, strong = false }: { label: string; value?: string; strong?: boolean }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, strong && styles.valueStrong]}>{value}</Text>
    </View>
  );
}

export default function HistoryView() {
  const { isExpanded } = useScreenSize();
  const maxWidth = isExpanded ? WIDE_CONTENT_MAX_WIDTH : CONTENT_MAX_WIDTH;
  const [inspections, setInspections] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState(NO_STATS);
  // False when the server could not be reached; the list then comes from this device.
  const [isOnline, setIsOnline] = useState(true);

  const loadFromServer = async () => {
    const response = await ApiService.getInspections({ page: 1, limit: 50 });
    if (!response.success) throw new Error(response.error?.message || "Could not load history");

    setInspections(
      response.data.inspections.map((item: any): HistoryEntry => ({
        id: item.inspectionId,
        formId: item.formId,
        summaryId: item.summaryId,
        freightBillNumber: item.freightBillNumber,
        printName: item.printName,
        companyName: item.companyName,
        date: item.date,
        time: item.time,
        completedAt: item.createdAt,
      }))
    );

    const statsResponse = await ApiService.getStatistics();
    if (statsResponse.success) setStats(statsResponse.data);
  };

  const loadFromDevice = async () => {
    setInspections(await StorageService.getInspectionHistory());
    setStats(await StorageService.getInspectionStats());
  };

  const loadInspections = useCallback(async () => {
    setLoading(true);
    try {
      await loadFromServer();
      setIsOnline(true);
    } catch (error) {
      console.warn("Server history unavailable, using this device's history:", error);
      setIsOnline(false);
      await loadFromDevice();
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadInspections();
    }, [loadInspections])
  );

  // When a waiting inspection reaches the server, reload so it moves into the list below.
  const outbox = useOutbox();
  const previousCount = useRef(outbox.length);
  useEffect(() => {
    if (outbox.length < previousCount.current) loadInspections();
    previousCount.current = outbox.length;
  }, [outbox.length, loadInspections]);

  const handleViewPdf = async (id: string) => {
    try {
      await PdfService.openInspectionPdf(id);
    } catch (error: any) {
      Alert.alert("Could not open PDF", error.message || "Please try again.");
    }
  };

  /** Opens the user's mail app with this inspection's PDF attached, addressed to the report email from Settings. */
  const handleEmail = async (inspection: HistoryEntry) => {
    try {
      const settings = await SettingsService.load();
      await EmailService.openReportEmail({
        inspectionId: inspection.id,
        recipientEmail: settings.ctpatReceiverEmail.trim(),
        formLabel: getFormById(inspection.formId)?.label ?? "Inspection",
        reference: inspection.summaryId || inspection.freightBillNumber || "",
        inspectorName: inspection.printName ?? "",
      });
    } catch (error: any) {
      Alert.alert("Could not open the mail app", error.message || "Please try again.");
    }
  };

  const handleDeleteInspection = (id: string) => {
    Alert.alert(
      "Delete Inspection",
      "This permanently deletes the inspection and its PDF. Continue?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              const response = await ApiService.deleteInspection(id);
              if (!response.success) throw new Error(response.error?.message || "Delete failed");
              await StorageService.deleteInspection(id);
              loadInspections();
            } catch (error: any) {
              Alert.alert("Error", error.message || "Failed to delete inspection");
            }
          },
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      <AppHeader title="Inspection History" />

      <ContentWidth maxWidth={maxWidth} style={styles.stats}>
        <StatTiles stats={stats} compact />
      </ContentWidth>

      <ScreenScroll
        style={styles.listContainer}
        maxContentWidth={maxWidth}
        contentContainerStyle={styles.listContent}
      >
        {!isOnline && (
          <View style={styles.offlineNotice}>
            <Icon name="wifi-off" size={26} color={COLORS.warningText} />
            <Text style={styles.offlineText}>Offline: showing inspections saved on this phone.</Text>
          </View>
        )}

        <OutboxList items={outbox} />

        {loading ? (
          <Text style={styles.loadingText}>Loading...</Text>
        ) : inspections.length === 0 ? (
          <View style={styles.empty}>
            <Icon name="clipboard-text-outline" size={64} color={COLORS.textMuted} />
            <Text style={styles.emptyText}>No completed inspections yet</Text>
          </View>
        ) : (
          // One column on phones, two when the window is wide (unfolded foldable).
          <View style={styles.cards}>
            {inspections.map((inspection) => (
              <View key={inspection.id} style={[styles.inspectionCard, isExpanded && styles.inspectionCardWide]}>
                <View style={styles.cardHeader}>
                  <Icon name="check-circle" size={30} color={COLORS.success} />
                  <View style={styles.cardHeaderText}>
                    <Text style={styles.cardTitle}>
                      {getFormById(inspection.formId)?.label ?? inspection.formId}
                    </Text>
                    <Text style={styles.cardSubtitle}>{inspection.summaryId}</Text>
                  </View>
                </View>

                <View style={styles.cardContent}>
                  {inspection.freightBillNumber ? (
                    <DetailRow label="Freight Bill:" value={inspection.freightBillNumber} strong />
                  ) : null}
                  <DetailRow label="Date:" value={inspection.date} />
                  <DetailRow label="Inspector:" value={inspection.printName} />
                  {inspection.companyName ? <DetailRow label="Company:" value={inspection.companyName} /> : null}
                  <DetailRow label="Submitted:" value={new Date(inspection.completedAt).toLocaleString()} />
                </View>

                <View style={styles.cardActions}>
                  <AppButton compact title="View PDF" icon="file-pdf-box" onPress={() => handleViewPdf(inspection.id)} style={styles.cardButton} />
                  <AppButton compact title="Email" icon="email-outline" variant="secondary" onPress={() => handleEmail(inspection)} style={styles.cardButton} />
                  <AppButton
                    compact
                    title="Delete"
                    icon="trash-can-outline"
                    variant="dangerOutline"
                    onPress={() => handleDeleteInspection(inspection.id)}
                    style={styles.cardButton}
                  />
                </View>
              </View>
            ))}
          </View>
        )}
      </ScreenScroll>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  stats: { padding: SPACING.lg },
  listContainer: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.xs,
  },
  offlineNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.warningSoft,
    borderColor: COLORS.warningBorder,
    borderWidth: 2,
    borderRadius: RADIUS,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
  },
  offlineText: { flex: 1, fontSize: FONT.body, fontWeight: "700", color: COLORS.warningText },
  cards: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACING.lg,
  },
  loadingText: {
    textAlign: "center",
    marginTop: 20,
    fontSize: FONT.body,
    color: COLORS.textMuted,
  },
  empty: { alignItems: "center", gap: 12, marginTop: 40 },
  emptyText: {
    textAlign: "center",
    fontSize: FONT.body,
    fontWeight: "700",
    color: COLORS.textMuted,
  },
  inspectionCard: {
    width: "100%",
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  inspectionCardWide: {
    // Two columns: half the row, minus half of the gap between them.
    width: "48.5%",
    flexGrow: 1,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.background,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  cardHeaderText: { flex: 1 },
  cardTitle: {
    fontSize: FONT.body + 1,
    fontWeight: "800",
    color: COLORS.text,
  },
  cardSubtitle: {
    fontSize: FONT.small,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  cardContent: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    gap: 10,
  },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 12,
  },
  label: {
    fontSize: FONT.small,
    fontWeight: "700",
    color: COLORS.textMuted,
  },
  // Long values (dates) wrap inside the row instead of pushing past the edge.
  value: {
    flexShrink: 1,
    fontSize: FONT.small,
    color: COLORS.text,
    textAlign: "right",
  },
  valueStrong: { fontSize: FONT.body, fontWeight: "800" },
  cardActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.lg,
    gap: SPACING.md,
  },
  cardButton: { flexGrow: 1, flexBasis: 140 },
});
