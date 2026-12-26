import { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Link, router } from "expo-router";
import { Card, PageHeader } from "../ui/Premium";
import { useTheme } from "../ui/ThemeProvider";
import type { Theme } from "../ui/theme";
import { FEN_CONTACT_EMAIL, fenContactLink } from "./contact";

type Page = {
  title: string;
  sections: string[];
  links?: { label: string; href: `https://${string}` }[];
};

export function LegalScreen({ page }: { page: Page }) {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Pressable onPress={() => router.back()}>
        <Text style={styles.back}>Back</Text>
      </Pressable>
      <PageHeader title={page.title} subtitle="A short guide to FEN. This is general information, not legal advice." />
      <Card>
        {page.sections.map((section) => (
          <View key={section} style={styles.row}>
            <View style={styles.dot} />
            <Text style={styles.text}>{section}</Text>
          </View>
        ))}
        {page.links?.map(({ label, href }) => (
          <Link key={href} href={href} accessibilityRole="link" style={styles.resourceLink}>{label}</Link>
        ))}
      </Card>
      <Card>
        <Text accessibilityRole="header" style={styles.contactTitle}>Contact FEN</Text>
        <Text style={styles.text}>For support, safety concerns, complaints, appeals or privacy and account requests, email FEN. You do not need an account to contact us.</Text>
        <Text selectable style={styles.text}>{FEN_CONTACT_EMAIL}</Text>
        <Link href={fenContactLink("FEN support or safety concern")} accessibilityRole="link" style={styles.resourceLink}>Email support or report a concern</Link>
        <Link href={fenContactLink("FEN complaint or appeal")} accessibilityRole="link" style={styles.resourceLink}>Make a complaint or request an appeal</Link>
        <Link href={fenContactLink("FEN privacy or account request")} accessibilityRole="link" style={styles.resourceLink}>Ask about privacy, access or account deletion</Link>
        <Text style={styles.text}>Include a safe job or report reference where relevant. Do not send passwords, identity documents or illegal imagery. FEN is not an emergency service or a 24-hour response service. If someone is in immediate danger, call 999.</Text>
      </Card>
    </ScrollView>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.bg,
  },
  content: {
    padding: theme.spacing.lg,
    paddingBottom: 80,
    gap: theme.spacing.md,
  },
  resourceLink: { color: theme.colors.text, fontSize: 15, textDecorationLine: "underline", paddingVertical: 8 },
  contactTitle: { color: theme.colors.text, fontSize: 18, fontWeight: "800" },
  back: {
    color: theme.colors.accent,
    fontSize: 15,
    fontWeight: "800",
  },
  row: {
    flexDirection: "row",
    gap: 10,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.accent,
    marginTop: 6,
  },
  text: {
    flex: 1,
    color: theme.colors.muted,
    fontSize: 15,
    lineHeight: 22,
  },
  });
}
