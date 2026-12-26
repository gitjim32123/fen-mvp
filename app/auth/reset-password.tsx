import { useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text } from "react-native";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import AppTextField from "../../components/ui/AppTextField";
import { FeedbackNotice, LoadingState } from "../../components/ui/Premium";
import { useTheme } from "../../components/ui/ThemeProvider";
import type { Theme } from "../../components/ui/theme";
import { restoreRecoverySession, saveRecoveredPassword } from "../../lib/passwordRecovery";
import { supabase } from "../../lib/supabase";

export default function ResetPasswordScreen() {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [ready, setReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    let active = true;
    async function check(url?: string | null) {
      try {
        // Web Supabase initializes its session from the URL automatically.
        const valid = await restoreRecoverySession(Platform.OS === "web" ? undefined : url);
        if (active) {
          setReady(valid);
          setError(valid ? null : "This reset link is missing or expired. Request a new one from Sign in.");
        }
      } catch {
        if (active) { setReady(false); setError("This reset link could not be opened. Request a new one from Sign in."); }
      } finally { if (active) setChecking(false); }
    }
    void Linking.getInitialURL().then(check).catch(() => check());
    const link = Linking.addEventListener("url", ({ url }) => { void check(url); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (!active) return;
      if (event === "PASSWORD_RECOVERY") { setReady(true); setChecking(false); setError(null); }
      if (event === "SIGNED_OUT") setReady(false);
    });
    return () => { active = false; link.remove(); subscription.unsubscribe(); };
  }, []);

  async function save() {
    if (!ready || saved || savingRef.current) return;
    savingRef.current = true; setSaving(true); setError(null);
    try {
      await saveRecoveredPassword(password, confirmation);
      setPassword(""); setConfirmation(""); setSaved(true);
    } catch (err: any) {
      setError(err?.message || "Could not update your password. Please try again.");
    } finally { savingRef.current = false; setSaving(false); }
  }

  if (checking) return <LoadingState text="Checking reset link..." fullScreen />;
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={styles.title}>Choose a new password</Text>
        {error ? <FeedbackNotice type="error" text={error} /> : null}
        {saved ? <FeedbackNotice type="success" text="Your password has been updated. You can now use it to sign in to FEN." /> : ready ? <>
          <Text style={styles.text}>Use at least 12 characters. A longer password is harder to guess.</Text>
          <AppTextField label="New password" placeholder="New password" autoComplete="new-password" autoCapitalize="none" autoCorrect={false} secureTextEntry value={password} onChangeText={setPassword} editable={!saving} />
          <AppTextField label="Confirm new password" placeholder="Confirm new password" autoComplete="new-password" autoCapitalize="none" autoCorrect={false} secureTextEntry value={confirmation} onChangeText={setConfirmation} editable={!saving} />
          <Pressable accessibilityRole="button" accessibilityLabel="Save new password" accessibilityState={{ disabled: saving, busy: saving }} style={styles.button} onPress={save} disabled={saving}>
            <Text style={styles.buttonText}>{saving ? "Saving..." : "Save new password"}</Text>
          </Pressable>
        </> : null}
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => router.replace(saved ? "/app" : "/auth/sign-in")}>
          <Text style={styles.buttonText}>{saved ? "Continue to FEN" : "Back to Sign in"}</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.colors.bg },
    content: { flexGrow: 1, justifyContent: "center", padding: 24, gap: 16, width: "100%", maxWidth: 560, alignSelf: "center" },
    title: { fontSize: 26, fontWeight: "800", color: theme.colors.text },
    text: { color: theme.colors.text, fontSize: 16 },
    button: { minHeight: 48, backgroundColor: theme.colors.accent, borderRadius: 14, padding: 16, alignItems: "center" },
    buttonText: { color: theme.colors.accentText, fontSize: 16, fontWeight: "700" },
  });
}
