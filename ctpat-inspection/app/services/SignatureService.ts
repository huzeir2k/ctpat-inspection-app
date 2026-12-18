import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { signatureTypeOf } from '../models/signatureType';

export interface StoredSignature {
  id: string;
  base64Data: string;
  /** drawn: typed text. uploaded: a picture. */
  type: 'drawn' | 'uploaded';
  name: string;
}

const SIGNATURES_DIR = `${FileSystem.documentDirectory}signatures`;
const BASE64 = { encoding: FileSystem.EncodingType.Base64 };
const isWeb = Platform.OS === 'web';

const pathOf = (id: string) => `${SIGNATURES_DIR}/${id}.png`;

const ensureDirectoryExists = async () => {
  const { exists } = await FileSystem.getInfoAsync(SIGNATURES_DIR);
  if (!exists) await FileSystem.makeDirectoryAsync(SIGNATURES_DIR, { intermediates: true });
};

/** Signatures kept for reuse: one file each on phones, in memory only on the web. */
class SignatureService {
  private webSignatures = new Map<string, StoredSignature>();

  async saveSignature(base64Data: string, type: StoredSignature['type']): Promise<StoredSignature> {
    const signature: StoredSignature = {
      id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      base64Data,
      type,
      name: `${type === 'drawn' ? 'Drawn' : 'Uploaded'} - ${new Date().toLocaleString()}`,
    };
    if (isWeb) {
      this.webSignatures.set(signature.id, signature);
    } else {
      await ensureDirectoryExists();
      await FileSystem.writeAsStringAsync(pathOf(signature.id), base64Data, BASE64);
    }
    return signature;
  }

  async getAllSignatures(): Promise<StoredSignature[]> {
    if (isWeb) return Array.from(this.webSignatures.values());

    await ensureDirectoryExists();
    const signatures: StoredSignature[] = [];
    for (const fileName of await FileSystem.readDirectoryAsync(SIGNATURES_DIR)) {
      if (!fileName.endsWith('.png')) continue;
      const id = fileName.replace('.png', '');
      try {
        const base64Data = await FileSystem.readAsStringAsync(pathOf(id), BASE64);
        signatures.push({ id, base64Data, type: signatureTypeOf(base64Data), name: `Signature - ${new Date().toLocaleString()}` });
      } catch (error) {
        console.error(`Could not read signature ${fileName}:`, error);
      }
    }
    return signatures;
  }

  async deleteSignature(id: string): Promise<void> {
    if (isWeb) this.webSignatures.delete(id);
    else await FileSystem.deleteAsync(pathOf(id), { idempotent: true });
  }
}

export default new SignatureService();
