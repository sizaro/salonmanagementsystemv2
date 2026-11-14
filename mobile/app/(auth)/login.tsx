import { router, useFocusEffect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { useSession } from "@/src/auth/SessionContext";
import { ApiClientError } from "@/src/network/apiClient";
import { brand, layout, spacing } from "@/src/theme/brand";
import { BrandBackdrop } from "@/src/ui/BrandBackdrop";
import { SalonBrandMark } from "@/src/ui/SalonBrandMark";

type LoginRequestState = "idle" | "submitting" | "validation_error" | "invalid_credentials" | "service_unavailable" | "connection_unavailable";

export default function LoginScreen() {
  const { signIn, status } = useSession();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [requestState, setRequestState] = useState<LoginRequestState>("idle");
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const isSubmitting = requestState === "submitting";
  const errorMessage = getErrorMessage(requestState, status);

  function resetRequestState() {
    if (requestState !== "idle") setRequestState("idle");
  }

  async function handleSignIn() {
    if (!identifier.trim() || !password) {
      setRequestState("validation_error");
      return;
    }

    setRequestState("submitting");
    try {
      await signIn({ email: identifier, password });
      Keyboard.dismiss();
      router.replace("/(owner)/dashboard");
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        setRequestState("invalid_credentials");
      } else if (error instanceof ApiClientError && error.isConnectionError) {
        setRequestState("connection_unavailable");
      } else {
        setRequestState("service_unavailable");
      }
    }
  }

  const returnToWelcome = useCallback(() => {
    Keyboard.dismiss();

    // Login is a normal stack route, not a modal. Going back preserves the
    // welcome route when it is below us; replace handles a direct/deep link.
    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace("/");
  }, []);

  useEffect(() => {
    const didShow = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const didHide = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));

    return () => {
      didShow.remove();
      didHide.remove();
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        // The first Android Back closes the keyboard. It must not also leave
        // the route while a person is still entering their credentials.
        if (keyboardVisible) {
          Keyboard.dismiss();
          return true;
        }

        returnToWelcome();
        return true;
      });

      return () => subscription.remove();
    }, [keyboardVisible, returnToWelcome])
  );

  return (
    <BrandBackdrop>
      <StatusBar style="light" />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.flex}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <SalonBrandMark />
          <View style={styles.card}>
            <View style={styles.routeControls}>
              <Pressable accessibilityLabel="Back to welcome" accessibilityRole="button" hitSlop={12} onPress={returnToWelcome} style={styles.backButton}>
                <Text style={styles.backText}>← Back</Text>
              </Pressable>
              <Pressable accessibilityLabel="Close sign in" accessibilityRole="button" hitSlop={12} onPress={returnToWelcome} style={({ pressed }) => [styles.closeButton, pressed && styles.closeButtonPressed]}>
                <Text style={styles.closeText}>×</Text>
              </Pressable>
            </View>
            <Text style={styles.eyebrow}>SECURE SALON ACCESS</Text>
            <Text accessibilityRole="header" style={styles.title}>Sign in to your workspace.</Text>
            <Text style={styles.copy}>Use your approved salon account to access your permitted workspace.</Text>
            {errorMessage ? <Text accessibilityRole="alert" style={styles.alert}>{errorMessage}</Text> : null}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Email address</Text>
              <TextInput
                accessibilityLabel="Email address"
                autoCapitalize="none"
                autoComplete="email"
                editable={!isSubmitting}
                keyboardType="email-address"
                onChangeText={(value) => { setIdentifier(value); resetRequestState(); }}
                placeholder="Email address"
                placeholderTextColor="#967887"
                returnKeyType="next"
                style={styles.input}
                textContentType="emailAddress"
                value={identifier}
              />
            </View>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Password</Text>
              <View style={styles.passwordField}>
                <TextInput
                  accessibilityLabel="Password"
                  autoComplete="current-password"
                  editable={!isSubmitting}
                  onChangeText={(value) => { setPassword(value); resetRequestState(); }}
                  onSubmitEditing={handleSignIn}
                  placeholder="Password"
                  placeholderTextColor="#967887"
                  returnKeyType="go"
                  secureTextEntry={!passwordVisible}
                  style={styles.passwordInput}
                  textContentType="password"
                  value={password}
                />
                <Pressable
                  accessibilityHint="Changes whether the password is visible"
                  accessibilityLabel={passwordVisible ? "Hide password" : "Show password"}
                  accessibilityRole="button"
                  onPress={() => setPasswordVisible((visible) => !visible)}
                  style={({ pressed }) => [styles.visibilityButton, pressed && styles.visibilityButtonPressed]}
                >
                  <Text style={styles.visibilityText}>{passwordVisible ? "Hide" : "Show"}</Text>
                </Pressable>
              </View>
            </View>
            <Pressable
              accessibilityHint="Signs in with your approved salon mobile access"
              accessibilityRole="button"
              accessibilityState={{ busy: isSubmitting }}
              disabled={isSubmitting}
              onPress={handleSignIn}
              style={({ pressed }) => [styles.signInButton, (pressed || isSubmitting) && styles.signInButtonPressed]}
            >
              <Text style={styles.signInButtonText}>{isSubmitting ? "Signing In…" : "Sign In"}</Text>
            </Pressable>
            <Text style={styles.helper}>Your password is sent only to the configured secure mobile service and is never stored on this device.</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </BrandBackdrop>
  );
}

function getErrorMessage(requestState: LoginRequestState, sessionStatus: ReturnType<typeof useSession>["status"]) {
  if (sessionStatus === "session_expired") return "Your previous session expired. Please sign in again.";
  if (sessionStatus === "connection_unavailable") return "We could not verify secure access. Please try again when the connection is restored.";
  if (requestState === "validation_error") return "Enter both your email address and password.";
  if (requestState === "invalid_credentials") return "Unable to sign in with those details.";
  if (requestState === "connection_unavailable") return "Unable to reach the secure mobile service. Check your connection and try again.";
  if (requestState === "service_unavailable") return "Secure mobile sign-in is temporarily unavailable. Please try again later.";
  return null;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, gap: spacing.xLarge, justifyContent: "space-between", paddingVertical: spacing.medium },
  card: { backgroundColor: "rgba(255, 250, 251, 0.97)", borderColor: "rgba(255,255,255,0.6)", borderRadius: layout.cardRadius, borderWidth: 1, gap: 15, padding: spacing.large, shadowColor: "#1f0714", shadowOpacity: 0.35, shadowRadius: 22, elevation: 8, width: "100%" },
  routeControls: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  backButton: { alignSelf: "flex-start", minHeight: 40, justifyContent: "center", paddingRight: spacing.small },
  backText: { color: brand.burgundy, fontSize: 14, fontWeight: "800" },
  closeButton: { alignItems: "center", borderRadius: 20, justifyContent: "center", minHeight: 40, minWidth: 40 },
  closeButtonPressed: { backgroundColor: brand.lilac },
  closeText: { color: brand.burgundy, fontSize: 28, fontWeight: "400", lineHeight: 32 },
  eyebrow: { color: brand.magenta, fontSize: 11, fontWeight: "900", letterSpacing: 1.3 },
  title: { color: brand.ink, fontSize: 29, fontWeight: "900", letterSpacing: -0.5, lineHeight: 35 },
  copy: { color: brand.muted, fontSize: 15, lineHeight: 22 },
  alert: { backgroundColor: "#ffe7ef", borderColor: "#f0b6ca", borderRadius: 12, borderWidth: 1, color: brand.plum, fontSize: 13, lineHeight: 19, padding: 12 },
  fieldGroup: { gap: 7 },
  label: { color: brand.ink, fontSize: 13, fontWeight: "800" },
  input: { backgroundColor: brand.white, borderColor: "#dac6d0", borderRadius: 14, borderWidth: 1, color: brand.ink, fontSize: 16, minHeight: 54, paddingHorizontal: 15, paddingVertical: 12 },
  passwordField: { alignItems: "center", backgroundColor: brand.white, borderColor: "#dac6d0", borderRadius: 14, borderWidth: 1, flexDirection: "row", minHeight: 54 },
  passwordInput: { color: brand.ink, flex: 1, fontSize: 16, minHeight: 52, paddingHorizontal: 15, paddingVertical: 12 },
  visibilityButton: { alignItems: "center", borderRadius: 10, justifyContent: "center", marginRight: 6, minHeight: 42, minWidth: 58, paddingHorizontal: 8 },
  visibilityButtonPressed: { backgroundColor: brand.lilac },
  visibilityText: { color: brand.burgundy, fontSize: 13, fontWeight: "900" },
  signInButton: { alignItems: "center", backgroundColor: brand.burgundy, borderRadius: layout.controlRadius, justifyContent: "center", marginTop: 4, minHeight: 56, paddingHorizontal: spacing.large },
  signInButtonPressed: { backgroundColor: brand.plum, opacity: 0.93 },
  signInButtonText: { color: brand.white, fontSize: 16, fontWeight: "900" },
  helper: { color: brand.muted, fontSize: 12, lineHeight: 18, textAlign: "center" }
});
