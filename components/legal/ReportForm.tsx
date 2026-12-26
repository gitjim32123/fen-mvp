import { useMemo, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { REPORT_REASONS } from "../../lib/reports";
import AppTextField from "../ui/AppTextField";
import { useTheme } from "../ui/ThemeProvider";

export default function ReportForm({ visible, onClose, onSubmit }: {
  visible: boolean;
  onClose: () => void;
  onSubmit: (reason: string, details: string) => Promise<boolean>;
}) {
  const theme = useTheme();
  const styles = useMemo(() => StyleSheet.create({
    overlay: { flex: 1, backgroundColor: theme.colors.overlay, justifyContent: "center", padding: 16 },
    panel: { backgroundColor: theme.colors.surface, padding: 20, borderRadius: 16, maxHeight: "90%", gap: 12 },
    title: { color: theme.colors.text, fontSize: 21, fontWeight: "800" },
    text: { color: theme.colors.text, lineHeight: 22 },
    choice: { borderWidth: 1, borderColor: theme.colors.borderStrong, borderRadius: 8, padding: 12, marginVertical: 4 },
    selected: { borderColor: theme.colors.accent, backgroundColor: theme.colors.accentSoft },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
    button: { padding: 14, borderRadius: 8, borderWidth: 1, borderColor: theme.colors.accent },
    error: { color: theme.colors.danger },
  }), [theme]);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  async function send() {
    if (sending.current) return;
    if (!reason) { setError("Choose a reason for this report."); return; }
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      if (await onSubmit(reason, details.trim())) {
        setReason(""); setDetails(""); onClose();
      } else setError("Your report was not sent. Please try again. Your text is kept here.");
    } catch {
      setError("Your report was not sent. Please try again. Your text is kept here.");
    } finally { sending.current = false; setBusy(false); }
  }
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={() => { if (!busy) onClose(); }}>
    <View style={styles.overlay}><View style={styles.panel} accessibilityViewIsModal>
      <Text accessibilityRole="header" style={styles.title}>Report a concern</Text>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Text style={styles.text}>You can report a new incident even if you reported this job before. If someone is in immediate danger, call 999. Do not download, screenshot, save or forward illegal imagery.</Text>
        {REPORT_REASONS.map(value => <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: reason === value, disabled: busy }} disabled={busy} onPress={() => setReason(value)} style={[styles.choice, reason === value && styles.selected]}>
          <Text style={styles.text}>{value}</Text>
        </Pressable>)}
        <AppTextField label="What happened? (optional)" hint="Use a safe description and time reference. Do not include private addresses, passwords or illegal material. Maximum 2,000 characters." value={details} onChangeText={setDetails} maxLength={2000} multiline editable={!busy} />
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      </ScrollView>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" disabled={busy} onPress={onClose} style={styles.button}><Text style={styles.text}>Cancel</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={send} style={styles.button}><Text style={styles.text}>{busy ? "Sending..." : "Send report"}</Text></Pressable>
      </View>
    </View></View>
  </Modal>;
}
