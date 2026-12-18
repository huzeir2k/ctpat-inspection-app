import { SignatureValue } from './InspectionForm';
import { StoredSignature } from '../services/SignatureService';
import { decodeSignatureText, normalizeSignatureText } from './signatureText';

/**
 * Converts a signature saved by the app into the shape the backend expects.
 * "drawn" signatures are really typed text; "uploaded" ones are pictures.
 */
export const toSignatureValue = (signature: StoredSignature): SignatureValue =>
  signature.type === 'uploaded'
    ? { type: 'image', data: signature.base64Data }
    : { type: 'typed', text: normalizeSignatureText(decodeSignatureText(signature.base64Data)) };

/** Short description shown in the form once a signature is chosen. */
export const describeSignature = (value: SignatureValue): string =>
  value.type === 'typed' ? `Signed: ${value.text}` : 'Signature image added';
