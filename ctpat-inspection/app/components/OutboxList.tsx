import React, { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { getFormById } from "../models/InspectionForm";
import { OutboxItem } from "../models/outbox";
import { COLORS, FONT, RADIUS, SPACING } from "../models/theme";
import OutboxService from "../services/OutboxService";
import AppButton from "./AppButton";
import Text from "./AppText";
import Icon from "./Icon";

const describeStatus = (item: OutboxItem): string => {
  if (item.status === "needs_attention") return item.lastError || "The server did not accept this inspection.";
  if (item.inspectionId) return "Saved. The email will be sent automatically.";
  return "Waiting for signal. It will be sent automatically.";
};

/** Inspections submitted on this device that have not fully reached the server yet. */
export default function OutboxList({ items }: { items: OutboxItem[] }) {
  const [isSending, setIsSending] = useState(false);

  if (items.length === 0) return null;

  const sendNow = async () => {
    setIsSending(true);
    try {
      await OutboxService.flush();
    } finally {
      setIsSending(false);
    }
  };

  const discard = (item: OutboxItem) => {
    if (item.inspectionId) {
      // Already on the server; only the email is given up.
      OutboxService.remove(item.id);
      return;
    }
    Alert.alert(
      "Discard Inspection",
      "This inspection was never sent. Discarding it deletes it from this device for good. Continue?",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: () => OutboxService.remove(item.id) },
      ]
    );
  };

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Icon name="clock-outline" size={28} color={COLORS.warningText} />
        <Text style={styles.title}>Waiting to send ({items.length})</Text>
      </View>
      <AppButton title={isSending ? "Sending..." : "Send now"} icon="send" onPress={sendNow} disabled={isSending} />

      {items.map((item) => {
        const attention = item.status === "needs_attention";
        return (
          <View key={item.id} style={[styles.card, attention && styles.cardAttention]}>
            <Text style={styles.cardTitle}>
              {getFormById(item.summary.formId)?.label ?? item.summary.formId}
              {item.summary.freightBillNumber ? ` · ${item.summary.freightBillNumber}` : ""}
            </Text>
            <Text style={styles.detail}>Submitted {new Date(item.queuedAt).toLocaleString()}</Text>
            <View style={styles.statusRow}>
              <Icon
                name={attention ? "alert-circle" : item.inspectionId ? "email-fast-outline" : "wifi-off"}
                size={24}
                color={attention ? COLORS.danger : COLORS.warningText}
              />
              <Text style={[styles.status, attention && styles.attentionText]}>{describeStatus(item)}</Text>
            </View>

            {attention && (
              <View style={styles.actions}>
                <AppButton compact title="Try again" icon="refresh" onPress={() => OutboxService.retry(item.id)} style={styles.actionButton} />
                <AppButton
                  compact
                  title={item.inspectionId ? "Skip email" : "Discard"}
                  icon={item.inspectionId ? "email-off-outline" : "trash-can-outline"}
                  variant="dangerOutline"
                  onPress={() => discard(item)}
                  style={styles.actionButton}
                />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
    gap: SPACING.md,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  title: {
    fontSize: FONT.heading,
    fontWeight: "800",
    color: COLORS.text,
  },
  card: {
    backgroundColor: COLORS.warningSoft,
    borderRadius: RADIUS,
    borderWidth: 2,
    borderColor: COLORS.warningBorder,
    padding: SPACING.lg,
    gap: 6,
  },
  cardAttention: {
    backgroundColor: COLORS.dangerSoft,
    borderColor: COLORS.danger,
  },
  cardTitle: {
    fontSize: FONT.body + 1,
    fontWeight: "800",
    color: COLORS.text,
  },
  detail: {
    fontSize: FONT.small,
    color: COLORS.textMuted,
  },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  status: {
    flex: 1,
    fontSize: FONT.small,
    fontWeight: "700",
    color: COLORS.warningText,
  },
  attentionText: {
    color: COLORS.danger,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACING.md,
    marginTop: SPACING.sm,
  },
  actionButton: { flexGrow: 1, flexBasis: 140 },
});
