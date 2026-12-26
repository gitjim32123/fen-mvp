import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { supabase } from "../../lib/supabase";
import { canModerate, getModerationQueue, getModerationActivity, MODERATION_ACTIONS, reviewReport, type ModerationAction, type ModerationActivity, type ModerationReport } from "../../lib/moderationReview";
import { confirmAction } from "../../lib/confirmAction";
import { Card, FeedbackNotice, LoadingState } from "../../components/ui/Premium";
import AppTextField from "../../components/ui/AppTextField";
import { useTheme } from "../../components/ui/ThemeProvider";

export default function ModerationScreen() {
  const theme = useTheme();
  const styles = useMemo(() => StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.colors.bg }, content: { padding: 20, gap: 14, paddingBottom: 90 },
    title: { color: theme.colors.text, fontSize: 24, fontWeight: "800" }, text: { color: theme.colors.text, lineHeight: 22 },
    button: { padding: 12, borderWidth: 1, borderColor: theme.colors.borderStrong, borderRadius: 10, marginVertical: 4 },
    selected: { borderColor: theme.colors.accent, backgroundColor: theme.colors.accentSoft },
  }), [theme]);
  const [loading, setLoading] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [selected, setSelected] = useState<ModerationReport | null>(null);
  const [activity, setActivity] = useState<ModerationActivity[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [logReady, setLogReady] = useState(false);
  const [feedback, setFeedback] = useState<{type: "success" | "error"; text: string} | null>(null);
  const mounted = useRef(false), writing = useRef(false), selection = useRef(0);
  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    const authorised = !!user && await canModerate();
    if (!mounted.current) return;
    setAllowed(authorised);
    if (!authorised) { setReports([]); setSelected(null); setActivity([]); return; }
    const rows = await getModerationQueue();
    if (mounted.current) setReports(rows);
  }, []);
  useEffect(() => {
    mounted.current = true;
    load().catch(() => { if (mounted.current) setFeedback({type:"error",text:"Moderation could not be loaded. No action was taken."}); })
      .finally(() => { if (mounted.current) setLoading(false); });
    return () => { mounted.current = false; selection.current++; };
  }, [load]);
  async function openReport(report: ModerationReport) {
    const request = ++selection.current;
    setSelected(report); setActivity([]); setLogReady(false); setNote(""); setFeedback(null);
    try { const rows = await getModerationActivity(report.id); if (mounted.current && selection.current===request) { setActivity(rows); setLogReady(true); } }
    catch { if (mounted.current && selection.current===request) setFeedback({type:"error",text:"The action log could not be loaded. Review it before taking a further decision."}); }
  }
  function chooseAction(action: ModerationAction) {
    if (!selected || writing.current || !logReady) return;
    const report = selected;
    if (note.trim().length<10) { setFeedback({type:"error",text:"Add a safe review reason of at least 10 characters."}); return; }
    confirmAction({
      title: "Confirm moderation decision",
      message: `${MODERATION_ACTIONS.find(option=>option.value===action)?.label}. This records your decision and reason. Removing a job cancels it; reopening never restores an old assignment. Restrictions do not settle payments.`,
      confirmText: "Record decision", destructive: action==="hide_job" || action==="restrict_account",
      onConfirm: async () => {
        if (writing.current || !mounted.current) return;
        writing.current=true; setBusy(true); setFeedback(null);
        try {
          await reviewReport(report.id,action,note);
          await load();
          if (!mounted.current) return;
          setActivity(await getModerationActivity(report.id)); setNote("");
          setFeedback({type:"success",text:"Decision recorded. Use the agreed support process to inform the affected person where appropriate, without disclosing the reporter or private notes."});
        } catch { if (mounted.current) { setLogReady(false); setFeedback({type:"error",text:"The decision could not be confirmed. Reopen the report and check its action log before trying again."}); } }
        finally { writing.current=false; if (mounted.current) setBusy(false); }
      },
    });
  }
  if (loading) return <LoadingState text="Checking moderation access..." fullScreen />;
  return <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
    <Pressable accessibilityRole="button" onPress={()=>router.back()}><Text style={styles.text}>Back</Text></Pressable>
    <Text accessibilityRole="header" style={styles.title}>Safety review</Text>
    {!allowed ? <FeedbackNotice type="warning" text="This area is only available to FEN’s authorised moderator. Sign in with an approved account." /> : <>
      <FeedbackNotice type="info" text="Private review workspace. Planned owner monitoring is roughly two hours a day, without backup cover. This is not an emergency or 24-hour response service. Do not open unknown links or copy illegal imagery. Follow the reviewed escalation procedure." />
      <Pressable accessibilityRole="button" style={styles.button} disabled={busy} onPress={()=>{setFeedback(null);void load().catch(()=>setFeedback({type:"error",text:"Could not refresh moderation. Please try again."}));}}><Text style={styles.text}>Refresh reports</Text></Pressable>
      {reports.length===0 ? <Text style={styles.text}>No reports in the current queue.</Text> : reports.map(report=><Pressable key={report.id} accessibilityRole="button" disabled={busy} style={[styles.button,selected?.id===report.id&&styles.selected]} onPress={()=>void openReport(report)}>
        <Text style={styles.text}>{report.reason} · {report.status}</Text><Text style={styles.text}>{report.job_title||"Report without a job"}</Text>
      </Pressable>)}
      {reports.length>=100 ? <FeedbackNotice type="warning" text="This batch shows up to 100 reports, with unresolved reports first. More may remain. Refresh as decisions are recorded, and review monitoring capacity if the queue keeps growing." /> : null}
      {selected ? <Card>
        <Text selectable style={styles.text}>Report reference: {selected.id}</Text>
        <Text style={styles.text}>Reported account: {selected.target_name||"Not specified"}</Text>
        <Text style={styles.text}>{selected.details||"No additional details supplied."}</Text>
        <AppTextField label="Review reason and safe reference" hint="Record the rule, evidence reference and decision. Do not include passwords, identity documents or illegal imagery." multiline maxLength={2000} value={note} onChangeText={setNote} editable={!busy} />
        {MODERATION_ACTIONS.filter(option=>!option.value.includes("account")||!!selected.target_user_id).filter(option=>!option.value.includes("job")||!!selected.job_id).map(option=><Pressable key={option.value} accessibilityRole="button" disabled={busy || !logReady} style={styles.button} onPress={()=>chooseAction(option.value)}><Text style={styles.text}>{busy?"Processing...":option.label}</Text></Pressable>)}
        <Text accessibilityRole="header" style={styles.title}>Private action log</Text>
        {activity.map(item=><View key={item.id}><Text style={styles.text}>{item.action}</Text><Text selectable style={styles.text}>Decision reference: {item.id}</Text><Text style={styles.text}>{item.note}</Text></View>)}
      </Card> : null}
    </>}
    {feedback ? <FeedbackNotice type={feedback.type} text={feedback.text} /> : null}
  </ScrollView>;
}
