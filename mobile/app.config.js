const baseConfig = require("./app.json");

const isProductionBuild = process.env.APP_VARIANT === "production";
const androidPackage = process.env.ANDROID_PACKAGE || "com.salehish.owner.development";
const iosBundleIdentifier = process.env.IOS_BUNDLE_IDENTIFIER || "com.salehish.owner.development";

if (isProductionBuild && (!process.env.ANDROID_PACKAGE || !process.env.IOS_BUNDLE_IDENTIFIER)) {
  throw new Error("Production builds require owned Android and iOS application identifiers.");
}

module.exports = {
  expo: {
    ...baseConfig.expo,
    name: process.env.APP_NAME || baseConfig.expo.name,
    slug: process.env.APP_SLUG || baseConfig.expo.slug,
    scheme: process.env.APP_SCHEME || baseConfig.expo.scheme,
    ios: {
      ...baseConfig.expo.ios,
      bundleIdentifier: iosBundleIdentifier,
      buildNumber: process.env.IOS_BUILD_NUMBER || "1"
    },
    android: {
      ...baseConfig.expo.android,
      package: androidPackage,
      versionCode: Number(process.env.ANDROID_VERSION_CODE || 1)
    },
    extra: {
      apiUrl: process.env.EXPO_PUBLIC_API_URL || null,
      eas: {
        projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID || undefined
      }
    }
  }
};
