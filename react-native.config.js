/**
 * ML Kit stays out of the iOS app. It sends usage analytics to Google, and iOS has no permission
 * that blocks it (SRS §3 constraint 11, D-09, D-243). iOS reads receipts with Apple Vision instead
 * (`modules/receipt-text`).
 */
module.exports = {
  dependencies: {
    '@react-native-ml-kit/text-recognition': { platforms: { ios: null } },
  },
};
