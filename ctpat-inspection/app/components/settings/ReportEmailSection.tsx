import React, { useState } from "react";
import { Alert, View } from "react-native";
import AppButton from "../AppButton";
import Text from "../AppText";
import SettingsSection, { SettingsField, settingsStyles } from "./SettingsSection";
import { validateEmail } from "../../models/accountFields";

interface Props {
  email: string;
  onChange: (email: string) => void;
  /** Resolves to whether it was saved. */
  onSave: () => Promise<boolean>;
  isSaving: boolean;
}

/** The address filled in on every new inspection. */
export default function ReportEmailSection({ email, onChange, onSave, isSaving }: Props) {
  const [isEditing, setIsEditing] = useState(false);

  const handleSave = async () => {
    // Empty is allowed: then every inspection asks for the address.
    if (email.trim() && validateEmail(email)) {
      Alert.alert("Error", "Please enter a valid email address");
      return;
    }
    if (await onSave()) setIsEditing(false);
  };

  return (
    <SettingsSection icon="email-outline" title="Default Report Email">
      <Text style={settingsStyles.description}>
        Filled in on every new inspection. You can still change it on each one.
      </Text>

      {isEditing ? (
        <>
          <SettingsField
            label="Report email address"
            placeholder="example@ctpat.gov"
            value={email}
            onChangeText={onChange}
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <View style={settingsStyles.buttonRow}>
            <AppButton
              title={isSaving ? "Saving..." : "Save Email"}
              icon="check"
              onPress={handleSave}
              disabled={isSaving}
              style={settingsStyles.rowButton}
            />
            <AppButton title="Cancel" variant="secondary" onPress={() => setIsEditing(false)} style={settingsStyles.rowButton} />
          </View>
        </>
      ) : (
        <>
          {email ? (
            <>
              <Text style={settingsStyles.label}>Current Email</Text>
              <Text style={settingsStyles.value}>{email}</Text>
            </>
          ) : (
            <Text style={settingsStyles.description}>None set: each inspection asks for the address.</Text>
          )}
          <AppButton
            title={email ? "Edit Email" : "Add Email"}
            icon="pencil-outline"
            variant="secondary"
            onPress={() => setIsEditing(true)}
          />
        </>
      )}
    </SettingsSection>
  );
}
