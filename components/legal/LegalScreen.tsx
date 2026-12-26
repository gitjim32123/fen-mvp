import { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Link, router } from "expo-router";
import { Card, PageHeader } from "../ui/Premium";
import { useTheme } from "../ui/ThemeProvider";
import type { Theme } from "../ui/theme";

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
