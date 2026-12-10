import React, { useCallback, useEffect, useState } from "react";
import { Alert, Platform, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import AppButton from "../components/AppButton";
import AppHeader from "../components/AppHeader";
import Text from "../components/AppText";
import Icon, { IconName } from "../components/Icon";
import ChecklistSection from "../components/ChecklistSection";
import ContentWidth from "../components/ContentWidth";
import DynamicField from "../components/DynamicField";
import FormTypePicker from "../components/FormTypePicker";
import KeyboardAwareScrollView from "../components/KeyboardAwareScrollView";
import useScreenSize from "../components/useScreenSize";
import {
  FieldValue,
  FormDefinition,
  FORMS,
  getFormById,
  getMissingItems,
  InspectionDraft,
  isFieldVisible,
  createEmptyDraft,
  reconcileDraft,
  toSubmission,
} from "../models/InspectionForm";
import { COLORS, FONT, INPUT_HEIGHT, MIN_TOUCH_TARGET, RADIUS, SPACING, WIDE_CONTENT_MAX_WIDTH } from "../models/theme";
import EmailService from "../services/EmailService";
import OutboxService from "../services/OutboxService";
import PdfService from "../services/PdfService";
import SettingsService from "../services/SettingsService";
import StorageService from "../services/StorageService";

type Tab = "checklist" | "signoff";

/** A blank inspection, with the report email and inspector name from Settings filled in. */
const newDraft = async (selected: FormDefinition) => {
  const settings = await SettingsService.load();
  return createEmptyDraft(selected, new Date(), {
    recipientEmail: settings.ctpatReceiverEmail,
    inspectorName: settings.inspectorName,
  });
};

export default function InspectionView() {
  const { isExpanded } = useScreenSize();
  const [draft, setDraft] = useState<InspectionDraft | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("checklist");
  const [isBusy, setIsBusy] = useState(false);

  const form = draft ? getFormById(draft.formId) : undefined;

  const selectForm = useCallback(async (formId: string) => {
    const selected = getFormById(formId);
    if (!selected) return;
    const saved = await StorageService.loadDraft(formId);
    setDraft(saved ? reconcileDraft(selected, saved) : await newDraft(selected));
    setActiveTab("checklist");
  }, []);

  const updateDraft = (change: (current: InspectionDraft) => InspectionDraft) => {
    setDraft((current) => (current ? change(current) : current));
  };

  // Keep the draft on the device so an interrupted inspection can be resumed.
  useEffect(() => {
    if (!draft) return;
    const timer = setTimeout(() => {
      StorageService.saveDraft(draft).catch((error) => console.error("Draft save failed:", error));
    }, 500);
    return () => clearTimeout(timer);
  }, [draft]);

  const toggleItem = (itemId: string) =>
    updateDraft((current) => ({
      ...current,
      checklist: { ...current.checklist, [itemId]: !current.checklist[itemId] },
    }));

  const setValue = (key: string, value: FieldValue) =>
    updateDraft((current) => ({ ...current, values: { ...current.values, [key]: value } }));

  const handlePreview = async () => {
    if (!draft || !form) return;
    setIsBusy(true);
    try {
      await PdfService.previewDraft(toSubmission(form, draft));
    } catch (error: any) {
      Alert.alert("Could not create preview", error.message || "Please try again.");
    } finally {
      setIsBusy(false);
    }
  };

  /** Opens the user's own mail app with the PDF attached; they tap Send there. */
  const emailFromPhone = async (inspectionId: string, summaryId: string, recipient: string, printName: string, formLabel: string) => {
    try {
      await EmailService.openReportEmail({ inspectionId, recipientEmail: recipient, formLabel, reference: summaryId, inspectorName: printName });
    } catch (error: any) {
      Alert.alert("Could not open the mail app", error.message || "Please try again.");
    }
  };

  const viewPdfButton = (inspectionId: string) => ({
    text: "View PDF",
    onPress: () =>
      PdfService.openInspectionPdf(inspectionId).catch((error) => Alert.alert("Could not open PDF", error.message)),
  });

  const handleSubmit = async () => {
    if (!draft || !form) return;

    const missing = getMissingItems(form, draft);
    if (missing.length > 0) {
      Alert.alert("Missing Information", missing.map((item) => `• ${item}`).join("\n"));
      return;
    }

    setIsBusy(true);
    const recipient = draft.recipientEmail.trim();
    const printName = String(draft.values.printName ?? "");
    const companyName = (await SettingsService.load()).companyName.trim();

    // Saved on the device first, so the inspection survives no signal or the app closing.
    // The server only stores it and makes the PDF: the email goes out from the user's own mail app.
    let id: string;
    try {
      ({ id } = await OutboxService.enqueue({
        submission: { ...toSubmission(form, draft), ...(companyName && { companyName }) },
        recipientEmail: "",
        summary: {
          formId: form.id,
          freightBillNumber: String(draft.values.freightBillNumber ?? ""),
          printName,
          date: String(draft.values.date ?? ""),
          time: String(draft.values.time ?? ""),
        },
      }));
    } catch (error: any) {
      setIsBusy(false);
      Alert.alert("Could not save the inspection", error.message || "Please try again.");
      return;
    }

    try {
      await OutboxService.flush({ reportingOn: id });
      const waiting = await OutboxService.get(id);

      // The server refused the data itself: keep the form open so it can be corrected.
      if (waiting?.status === "needs_attention" && !waiting.inspectionId) {
        await OutboxService.remove(id);
        Alert.alert("Submission failed", waiting.lastError || "The server rejected the inspection.");
        return;
      }

      await StorageService.clearDraft(form.id);
      setDraft(await newDraft(form));
      setActiveTab("checklist");

      const sent = waiting ? undefined : OutboxService.getSent(id);
      if (sent) {
        if (recipient && Platform.OS === "web") {
          // Browsers block opening the mail program unless it follows a click, and the
          // submission took a while: let the user click to open it.
          Alert.alert("Inspection Submitted", `${form.label}\n${sent.summaryId ?? ""}`, [
            viewPdfButton(sent.inspectionId),
            {
              text: "Email Report",
              onPress: () => emailFromPhone(sent.inspectionId, sent.summaryId ?? "", recipient, printName, form.label),
            },
          ]);
        } else if (recipient) {
          // Straight into the mail app with the report attached.
          await emailFromPhone(sent.inspectionId, sent.summaryId ?? "", recipient, printName, form.label);
          Alert.alert(
            "Inspection Submitted",
            `${form.label}\n${sent.summaryId ?? ""}\n\nIf you did not send the email, you can send it again from Inspection History.`,
            [viewPdfButton(sent.inspectionId), { text: "OK" }]
          );
        } else {
          Alert.alert("Inspection Submitted", `${form.label}\n${sent.summaryId ?? ""}`, [
            viewPdfButton(sent.inspectionId),
            { text: "Email", onPress: () => emailFromPhone(sent.inspectionId, sent.summaryId ?? "", "", printName, form.label) },
            { text: "OK" },
          ]);
        }
      } else if (waiting?.inspectionId) {
        Alert.alert(
          "Inspection Submitted",
          `${form.label}\n${waiting.summaryId ?? ""}\n\nIt is still being finished on the server. You can email it from Inspection History in a moment.`
        );
      } else {
        Alert.alert(
          "Saved on this device",
          "There is no connection right now. The inspection will be uploaded automatically as soon as there is signal. Then email it from Inspection History."
        );
      }
    } finally {
      setIsBusy(false);
    }
  };

  const completedCount = form && draft ? form.checklist.filter((item) => draft.checklist[item.id]).length : 0;
  const sections = form
    ? Array.from(new Set(form.fields.map((field) => field.section)))
    : [];

  const checklistTitle = form ? `Checklist (${completedCount}/${form.checklist.length})` : "";

  const renderChecklist = () =>
    form && draft ? (
      <>
        <Text style={styles.formTitle}>{form.title}</Text>
        <ChecklistSection items={form.checklist} checked={draft.checklist} onToggle={toggleItem} />
      </>
    ) : null;

  const renderSignOff = () =>
    form && draft ? (
      <>
        {sections.map((section) => (
          <View key={section}>
            <Text style={styles.sectionTitle}>{section}</Text>
            {form.fields
              .filter((field) => field.section === section && isFieldVisible(field, draft.values))
              .map((field) => (
                <DynamicField
                  key={field.key}
                  field={field}
                  value={draft.values[field.key]}
                  onChange={(value) => setValue(field.key, value)}
                />
              ))}
          </View>
        ))}

        <Text style={styles.sectionTitle}>Email Report (optional)</Text>
        <Text style={styles.hint}>Who should receive the PDF? Leave empty to skip.</Text>
        <TextInput
          style={styles.input}
          value={draft.recipientEmail}
          onChangeText={(recipientEmail) => updateDraft((current) => ({ ...current, recipientEmail }))}
          placeholder="recipient@example.com"
          placeholderTextColor={COLORS.textMuted}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Email report to"
        />

        <View style={styles.actions}>
          <AppButton title="Preview PDF" icon="file-eye-outline" variant="secondary" onPress={handlePreview} disabled={isBusy} />
          <AppButton title="Submit Inspection" icon="send" variant="success" onPress={handleSubmit} isLoading={isBusy} />
        </View>
      </>
    ) : null;

  const renderForm = () => {
    // A wide window (unfolded foldable) shows both halves at once instead of tabs.
    // The draft lives in this component, so resizing never loses what was typed.
    if (isExpanded) {
      return (
        <ContentWidth maxWidth={WIDE_CONTENT_MAX_WIDTH} style={styles.panes}>
          <View style={styles.pane}>
            <Text style={styles.paneTitle}>{checklistTitle}</Text>
            <KeyboardAwareScrollView style={styles.paneScroll} maxContentWidth={WIDE_CONTENT_MAX_WIDTH}>
              {renderChecklist()}
            </KeyboardAwareScrollView>
          </View>
          <View style={styles.pane}>
            <Text style={styles.paneTitle}>Sign Off</Text>
            <KeyboardAwareScrollView style={styles.paneScroll} maxContentWidth={WIDE_CONTENT_MAX_WIDTH}>
              {renderSignOff()}
            </KeyboardAwareScrollView>
          </View>
        </ContentWidth>
      );
    }

    const tab = (id: Tab, label: string, icon: IconName) => {
      const isActive = activeTab === id;
      return (
        <TouchableOpacity
          style={[styles.tab, isActive && styles.activeTab]}
          onPress={() => setActiveTab(id)}
          accessibilityRole="tab"
          accessibilityLabel={label}
          accessibilityState={{ selected: isActive }}
          aria-selected={isActive}
        >
          <Icon name={icon} size={26} color={isActive ? COLORS.primary : COLORS.textMuted} />
          <Text chrome style={[styles.tabText, isActive && styles.activeTabText]}>
            {label}
          </Text>
        </TouchableOpacity>
      );
    };

    return (
      <>
        <View style={styles.tabContainer}>
          {tab("checklist", checklistTitle, "format-list-checks")}
          {tab("signoff", "Sign Off", "draw-pen")}
        </View>

        <KeyboardAwareScrollView style={styles.content} contentContainerStyle={styles.contentInner}>
          {activeTab === "checklist" ? (
            <>
              {renderChecklist()}
              <AppButton
                title="Next: Sign Off"
                icon="arrow-right"
                onPress={() => setActiveTab("signoff")}
                style={styles.nextButton}
              />
            </>
          ) : (
            renderSignOff()
          )}
        </KeyboardAwareScrollView>
      </>
    );
  };

  return (
    <View style={styles.container}>
      <AppHeader title="CTPAT Inspection" />

      <ContentWidth style={styles.pickerArea}>
        <FormTypePicker forms={FORMS} selectedFormId={draft?.formId ?? null} onSelect={selectForm} />
      </ContentWidth>

      {form && draft ? (
        renderForm()
      ) : (
        <View style={styles.empty}>
          <Icon name="clipboard-arrow-up-outline" size={72} color={COLORS.primary} />
          <Text style={styles.emptyText}>Choose the kind of inspection you need to complete.</Text>
          <Text style={styles.emptyHint}>Tap the box above to pick a form.</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  pickerArea: { padding: SPACING.lg },
  tabContainer: {
    flexDirection: "row",
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  tab: {
    flex: 1,
    flexDirection: "row",
    gap: 8,
    minHeight: MIN_TOUCH_TARGET + 16,
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 4,
    borderBottomColor: "transparent",
  },
  activeTab: { borderBottomColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  tabText: { fontSize: FONT.body, color: COLORS.textMuted, fontWeight: "700", flexShrink: 1 },
  activeTabText: { color: COLORS.primary },
  content: { flex: 1 },
  contentInner: { paddingTop: SPACING.lg },
  // Wide windows: checklist and sign-off side by side, each scrolling on its own.
  panes: { flex: 1, flexDirection: "row", gap: SPACING.lg, paddingHorizontal: SPACING.lg },
  pane: { flex: 1, minWidth: 0 },
  paneTitle: { fontSize: FONT.heading, fontWeight: "800", color: COLORS.primary, paddingVertical: SPACING.sm },
  paneScroll: { flex: 1 },
  formTitle: { fontSize: FONT.small, fontWeight: "700", color: COLORS.textMuted, marginBottom: 14 },
  sectionTitle: { fontSize: FONT.heading, fontWeight: "800", color: COLORS.text, marginTop: 16, marginBottom: 12 },
  hint: { fontSize: FONT.small, color: COLORS.textMuted, marginTop: -6, marginBottom: 10 },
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
  actions: { marginTop: 28, gap: 14 },
  nextButton: { marginTop: 8 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: 30, gap: 12 },
  emptyText: { fontSize: FONT.heading, fontWeight: "700", color: COLORS.text, textAlign: "center" },
  emptyHint: { fontSize: FONT.body, color: COLORS.textMuted, textAlign: "center" },
});
