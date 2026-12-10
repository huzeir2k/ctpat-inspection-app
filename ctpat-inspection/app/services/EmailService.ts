import * as MailComposer from "expo-mail-composer";
import { Linking, Platform } from "react-native";
import PdfService from "./PdfService";

export type ReportEmail = {
  inspectionId: string;
  /** Empty: the user picks the recipient in their mail app. */
  recipientEmail: string;
  /** Form type (e.g. "Flatbed 6-Point") for the subject line. */
  formLabel: string;
  /** Seal, truck or container number that identifies the inspection. */
  reference: string;
  inspectorName: string;
};

const compose = ({ formLabel, reference, inspectorName }: ReportEmail) => ({
  subject: `CTPAT Inspection Report - ${formLabel} - ${reference}`,
  body: `Hello,

Please find attached the CTPAT inspection report for ${formLabel} (${reference}).

This inspection was completed by: ${inspectorName}

Best regards`,
});

/**
 * Emails inspection reports from the user's own mail app (Gmail, Outlook, Samsung Mail,
 * Apple Mail...), so the report comes from their own address and the server sends nothing.
 */
class EmailService {
  /**
   * Downloads the report's PDF and opens the mail app with it attached and the recipient,
   * subject and message filled in. The user taps Send in their mail app.
   *
   * On the web, where a page cannot attach files to an email, the PDF is downloaded and an
   * email is started with the mail program; the user attaches the downloaded file.
   */
  async openReportEmail(report: ReportEmail): Promise<void> {
    const { subject, body } = compose(report);

    if (Platform.OS === "web") {
      // Open the mail program first, while the click that asked for it still counts:
      // browsers block it once the PDF download has taken a moment.
      const query = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
        `${body}\n\n(Attach the PDF that was just downloaded.)`
      )}`;
      const opened = Linking.openURL(`mailto:${encodeURIComponent(report.recipientEmail)}?${query}`);
      await PdfService.downloadInspectionPdf(report.inspectionId);
      await opened;
      return;
    }

    if (!(await MailComposer.isAvailableAsync())) {
      throw new Error("No email app is set up on this device. Add an account in Gmail, Outlook or your mail app and try again.");
    }

    const pdfPath = await PdfService.downloadInspectionPdf(report.inspectionId);
    await MailComposer.composeAsync({
      recipients: report.recipientEmail ? [report.recipientEmail] : [],
      subject,
      body,
      attachments: [pdfPath],
    });
  }
}

export default new EmailService();
