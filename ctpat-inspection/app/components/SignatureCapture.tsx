import * as ImagePicker from 'expo-image-picker';
import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from './AppText';
import useScreenSize from './useScreenSize';
import AppButton from './AppButton';
import Icon from './Icon';
import { COLORS, FONT, MIN_TOUCH_TARGET, RADIUS } from '../models/theme';
import SignatureService, { StoredSignature } from '../services/SignatureService';

interface SignatureCaptureProps {
  onSignatureSaved: (signature: StoredSignature) => void;
  currentSignatureId?: string;
}

export default function SignatureCapture({ onSignatureSaved }: SignatureCaptureProps) {
  const insets = useSafeAreaInsets();
  const { isExpanded } = useScreenSize();
  const [showModal, setShowModal] = useState(false);
  const [savedSignatures, setSavedSignatures] = useState<StoredSignature[]>([]);
  const [signatureInput, setSignatureInput] = useState('');

  const handleSaveTextSignature = async () => {
    if (!signatureInput.trim()) {
      Alert.alert('Error', 'Please enter your signature text');
      return;
    }

    try {
      // Create a simple text-based signature representation
      // Use btoa for web, Buffer for native
      let base64Data: string;
      if (typeof Buffer !== 'undefined') {
        base64Data = Buffer.from(signatureInput).toString('base64');
      } else {
        base64Data = btoa(signatureInput);
      }
      
      const savedSignature = await SignatureService.saveSignature(base64Data, 'drawn');
      onSignatureSaved(savedSignature);
      setSignatureInput('');
      setShowModal(false);
      Alert.alert('Success', 'Signature saved successfully');
    } catch (error) {
      console.error('Error saving signature:', error);
      Alert.alert('Error', 'Failed to save signature');
    }
  };

  const handleLoadSignatures = async () => {
    try {
      const signatures = await SignatureService.getAllSignatures();
      setSavedSignatures(signatures);
    } catch (error) {
      console.error('Error loading signatures:', error);
    }
  };

  const handleSelectSignature = async (signature: StoredSignature) => {
    try {
      const base64Data = await SignatureService.loadSignature(signature.id);
      if (base64Data) {
        const updatedSig: StoredSignature = { ...signature, base64Data };
        onSignatureSaved(updatedSig);
        setShowModal(false);
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to load signature');
    }
  };

  const handleDeleteSignature = (signatureId: string) => {
    Alert.alert(
      'Delete Signature',
      'Are you sure?',
      [
        { text: 'Cancel' },
        {
          text: 'Delete',
          onPress: async () => {
            try {
              await SignatureService.deleteSignature(signatureId);
              handleLoadSignatures();
              Alert.alert('Success', 'Signature deleted');
            } catch (error) {
              Alert.alert('Error', 'Failed to delete signature');
            }
          },
        },
      ]
    );
  };

  const handleUploadSignature = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [3, 1],
        // Lower quality keeps the picture small enough for the server's size limit
        quality: 0.5,
        base64: true,
      });

      if (!result.canceled && result.assets[0].base64) {
        const base64Data = result.assets[0].base64;
        const savedSignature = await SignatureService.saveSignature(base64Data, 'uploaded');
        onSignatureSaved(savedSignature);
        setShowModal(false);
        Alert.alert('Success', 'Signature uploaded successfully');
        handleLoadSignatures();
      }
    } catch (error) {
      console.error('Error uploading signature:', error);
      Alert.alert('Error', 'Failed to upload signature');
    }
  };


  return (
    <>
      <AppButton
        title="Add Signature"
        icon="draw-pen"
        variant="secondary"
        onPress={() => {
          setShowModal(true);
          handleLoadSignatures();
        }}
      />

      <Modal visible={showModal} animationType="slide" transparent>
        {/* The sheet sits at the bottom of the screen, so lift it above the keyboard. */}
        <KeyboardAvoidingView
          style={[styles.modalContainer, isExpanded && styles.modalContainerCentered]}
          behavior="padding"
        >
          <View style={[styles.modalContent, isExpanded ? styles.modalContentCentered : { paddingBottom: insets.bottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} accessibilityRole="header">Signature</Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={styles.closeButton}
                onPress={() => setShowModal(false)}
              >
                <Icon name="close" size={32} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} keyboardShouldPersistTaps="handled">
              {/* Signature Input */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Type your signature</Text>
                <Text style={styles.sectionDescription}>
                  Type your full name or initials. To use your handwritten signature, sign a piece of paper
                  and upload a photo of it below.
                </Text>
                <TextInput
                  style={styles.signatureInput}
                  placeholder="Type your signature here..."
                  value={signatureInput}
                  onChangeText={setSignatureInput}
                  multiline
                  placeholderTextColor={COLORS.textMuted}
                  accessibilityLabel="Your signature"
                />
                <AppButton title="Save Signature" icon="check" onPress={handleSaveTextSignature} />
              </View>

              {/* Upload Signature */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Or upload a photo</Text>
                <Text style={styles.sectionDescription}>A photo of your signature on paper.</Text>
                <AppButton title="Upload Image" icon="camera" variant="secondary" onPress={handleUploadSignature} />
              </View>

              {/* Saved Signatures */}
              {savedSignatures.length > 0 && (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>Saved signatures ({savedSignatures.length})</Text>
                  {savedSignatures.map((sig) => (
                    <View key={sig.id} style={styles.signatureCard}>
                      <View style={styles.signatureInfo}>
                        <Icon name={sig.type === 'uploaded' ? 'image-outline' : 'draw-pen'} size={26} color={COLORS.textMuted} />
                        <Text style={styles.signatureLabel}>{sig.name}</Text>
                      </View>
                      <View style={styles.signatureActions}>
                        <AppButton compact title="Use" icon="check" onPress={() => handleSelectSignature(sig)} style={styles.cardButton} />
                        <AppButton
                          compact
                          title="Delete"
                          icon="trash-can-outline"
                          variant="dangerOutline"
                          onPress={() => handleDeleteSignature(sig.id)}
                          style={styles.cardButton}
                        />
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>

            <View style={styles.modalFooter}>
              <AppButton title="Close" variant="secondary" onPress={() => setShowModal(false)} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  modalContainer: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  // A wide window (unfolded foldable) gets a centred dialog instead of a sheet from the bottom.
  modalContainerCentered: {
    justifyContent: 'center',
    padding: 24,
  },
  modalContent: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '92%',
    overflow: 'hidden',
  },
  modalContentCentered: {
    borderRadius: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingLeft: 20,
    paddingRight: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modalTitle: {
    fontSize: FONT.heading,
    fontWeight: '800',
    color: COLORS.text,
  },
  closeButton: {
    minWidth: MIN_TOUCH_TARGET + 8,
    minHeight: MIN_TOUCH_TARGET + 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  modalFooter: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  section: {
    marginBottom: 28,
  },
  sectionTitle: {
    fontSize: FONT.body + 1,
    fontWeight: '800',
    color: COLORS.text,
    marginBottom: 6,
  },
  sectionDescription: {
    fontSize: FONT.small,
    color: COLORS.textMuted,
    marginBottom: 12,
    lineHeight: 22,
  },
  signatureInput: {
    borderWidth: 2,
    borderColor: COLORS.border,
    borderRadius: RADIUS,
    padding: 14,
    fontSize: FONT.input + 2,
    color: COLORS.text,
    backgroundColor: COLORS.surface,
    marginBottom: 14,
    minHeight: 96,
    textAlignVertical: 'top',
  },
  signatureCard: {
    backgroundColor: COLORS.background,
    borderRadius: RADIUS,
    padding: 14,
    marginBottom: 12,
    gap: 12,
  },
  signatureInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  signatureLabel: {
    flex: 1,
    fontSize: FONT.body,
    fontWeight: '700',
    color: COLORS.text,
  },
  signatureActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  cardButton: { flexGrow: 1 },
});
