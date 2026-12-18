/**
 * Tells a saved picture from saved typed text by how its base64 data starts. On phones only the
 * data is stored, not which kind it is. Keep this file free of imports so it can be unit-tested
 * on its own (e2e/unit/signatureType.test.js).
 */
const PICTURE_STARTS = ['iVBORw0KGgo' /* PNG */, '/9j/' /* JPEG */];

export const signatureTypeOf = (base64Data: string): 'drawn' | 'uploaded' =>
  PICTURE_STARTS.some((start) => base64Data.startsWith(start)) ? 'uploaded' : 'drawn';
