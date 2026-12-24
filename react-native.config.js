/**
 * ML Kit stays out of the iOS app. It sends usage analytics to Google, and iOS has no permission
 * that blocks it (SRS §3 constraint 11, D-09, D-31). `src/ai/receipt/ocr-provider.ts` offers no
 * OCR on iOS, so nothing calls it there.
 */
module.exports = {
  dependencies: {
    '@react-native-ml-kit/text-recognition': { platforms: { ios: null } },
  },
};
