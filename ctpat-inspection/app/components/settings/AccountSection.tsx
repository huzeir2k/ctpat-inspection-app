import { useFocusEffect } from "expo-router";
import React, { useCallback, useState } from "react";
import { Alert } from "react-native";
import AppButton from "../AppButton";
import Text from "../AppText";
import SettingsSection, { settingsStyles } from "./SettingsSection";
import SupabaseAuthService from "../../services/SupabaseAuthService";

const confirmSignOut = () => {
  Alert.alert("Sign Out", "Are you sure you want to sign out?", [
    { text: "Cancel" },
    // The root layout shows the login screen as soon as the session ends.
    { text: "Sign Out", onPress: () => SupabaseAuthService.signOut() },
  ]);
};

export default function AccountSection() {
  const [userEmail, setUserEmail] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      SupabaseAuthService.getSession()
        .then((session) => setUserEmail(session?.user?.email ?? null))
        .catch((error) => console.error("Error loading auth info:", error));
    }, [])
  );

  return (
    <SettingsSection icon="account-circle-outline" title="Account">
      {userEmail && (
        <>
          <Text style={settingsStyles.label}>Signed in as</Text>
          <Text style={settingsStyles.value}>{userEmail}</Text>
        </>
      )}
      <AppButton title="Sign Out" icon="logout" variant="dangerOutline" onPress={confirmSignOut} />
    </SettingsSection>
  );
}
