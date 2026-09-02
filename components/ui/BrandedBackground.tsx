import { ReactNode, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useTheme } from "./ThemeProvider";
import type { Theme } from "./theme";

export type BrandedSceneVariant =
  | "neighborhood"
  | "outreach"
  | "community"
  | "connection"
  | "profile"
  | "quiet";

export function BrandedAppBackground({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View style={styles.shell}>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.atmosphere}
      >
        <View style={styles.greenGlow} />
        <View style={styles.floralGlow} />
      </View>
      <View style={styles.content}>{children}</View>
    </View>
  );
}

export function BrandedScene({
  variant,
  compact = false,
}: {
  variant: BrandedSceneVariant;
  compact?: boolean;
}) {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const placement = {
    neighborhood: styles.neighborhood,
    outreach: styles.outreach,
    community: styles.community,
    connection: styles.connection,
    profile: styles.profile,
    quiet: styles.quiet,
  }[variant];

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.scene, compact && styles.sceneCompact]}
    >
      <View style={[styles.motif, placement, compact && styles.motifCompact]}>
        <FenCommunityMotif compact={compact} quiet={variant === "quiet"} />
      </View>
    </View>
  );
}

export function FenCommunityMotif({
  compact = false,
  quiet = false,
}: {
  compact?: boolean;
  quiet?: boolean;
}) {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.vector,
        quiet && styles.vectorQuiet,
        compact && styles.vectorCompact,
      ]}
    >
      <Svg width="100%" height="100%" viewBox="0 0 320 300">
        <Circle cx="160" cy="130" r="102" fill="none" stroke={theme.colors.fenMotifNeutral} strokeWidth="1.5" />
        <Circle cx="160" cy="130" r="72" fill="none" stroke={theme.colors.fenMotifPrimary} strokeWidth="1.5" />

        <Path
          d="M18 78 C72 54 104 76 143 58 C190 36 233 58 302 30"
          fill="none"
          stroke={theme.colors.fenMotifNeutral}
          strokeWidth="1.5"
        />
        <Path
          d="M6 214 C64 190 103 205 145 184 C201 156 250 190 314 164"
          fill="none"
          stroke={theme.colors.fenMotifPrimary}
          strokeWidth="1.5"
        />

        <Path
          d="M160 258 C143 231 100 186 100 130 C100 88 127 58 160 58 C193 58 220 88 220 130 C220 186 177 231 160 258 Z"
          fill="none"
          stroke={theme.colors.fenMotifPrimary}
          strokeWidth={compact ? 4 : 2.4}
          strokeLinejoin="round"
        />
        <Circle cx="160" cy="130" r="29" fill="none" stroke={theme.colors.fenMotifPrimary} strokeWidth={compact ? 4 : 2.4} />

        <Path
          d="M160 224 C151 192 177 169 166 135 C155 101 181 79 190 40"
          fill="none"
          stroke={theme.colors.fenMotifSecondary}
          strokeWidth={compact ? 4.5 : 2.8}
          strokeLinecap="round"
        />
        <Path
          d="M168 114 C145 109 137 92 140 77 C161 80 174 94 168 114 Z"
          fill="none"
          stroke={theme.colors.fenMotifSecondary}
          strokeWidth={compact ? 3.5 : 2.2}
          strokeLinejoin="round"
        />
        <Path
          d="M178 83 C189 63 207 60 220 67 C211 87 195 96 178 83 Z"
          fill="none"
          stroke={theme.colors.fenMotifSecondary}
          strokeWidth={compact ? 3.5 : 2.2}
          strokeLinejoin="round"
        />
        <Path
          d="M174 153 C194 138 212 142 223 153 C207 168 188 171 174 153 Z"
          fill="none"
          stroke={theme.colors.fenMotifSecondary}
          strokeWidth={compact ? 3.5 : 2.2}
          strokeLinejoin="round"
        />

        <Path
          d="M190 40 C222 53 241 68 264 86"
          fill="none"
          stroke={theme.colors.fenMotifPrimary}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <Path
          d="M174 153 C209 170 238 194 270 211"
          fill="none"
          stroke={theme.colors.fenMotifPrimary}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <Circle cx="264" cy="86" r={compact ? 6 : 4.5} fill={theme.colors.fenMotifSecondary} />
        <Circle cx="270" cy="211" r={compact ? 6 : 4.5} fill={theme.colors.fenMotifSecondary} />
        <Circle cx="220" cy="67" r={compact ? 4 : 3} fill={theme.colors.fenMotifPrimary} />
      </Svg>
    </View>
  );
}

export function TabBotanicalFlourish() {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.tabFlourish}
    >
      <Svg width="38" height="38" viewBox="0 0 38 38">
        <Circle cx="19" cy="19" r="17" fill="none" stroke={theme.colors.fenMotifPrimary} strokeWidth="1" />
        <Path
          d="M19 30 C16 25 11 20 11 14 C11 9 14.5 6 19 6 C23.5 6 27 9 27 14 C27 20 22 25 19 30 Z"
          fill="none"
          stroke={theme.colors.fenMotifPrimary}
          strokeWidth="1.2"
        />
        <Path
          d="M19 24 C18 19 22 17 20 12 C20 9 23 7 24 4"
          fill="none"
          stroke={theme.colors.fenMotifSecondary}
          strokeWidth="1.3"
          strokeLinecap="round"
        />
        <Circle cx="30" cy="8" r="1.8" fill={theme.colors.fenMotifSecondary} />
        <Path d="M24 4 L30 8" stroke={theme.colors.fenMotifPrimary} strokeWidth="0.9" />
      </Svg>
    </View>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
    shell: { flex: 1, backgroundColor: theme.colors.bg, overflow: "hidden" },
    content: { flex: 1 },
    atmosphere: { ...StyleSheet.absoluteFillObject, overflow: "hidden" },
    greenGlow: {
      position: "absolute", width: 360, height: 360, borderRadius: 180,
      top: -270, right: -220, backgroundColor: theme.colors.brandGlow,
    },
    floralGlow: {
      position: "absolute", width: 320, height: 320, borderRadius: 160,
      bottom: -250, left: -210, backgroundColor: theme.colors.floralGlow,
    },
    scene: { ...StyleSheet.absoluteFillObject, overflow: "hidden" },
    sceneCompact: {
      width: 112,
      height: 112,
      left: "50%",
      marginLeft: -56,
      right: undefined,
      bottom: undefined,
    },
    motif: {
      position: "absolute",
      width: 390,
      height: 365,
      opacity: theme.colors.fenMotifOpacity,
    },
    neighborhood: { top: -76, right: -188, transform: [{ rotate: "-8deg" }] },
    outreach: { top: -62, right: -164, transform: [{ rotate: "8deg" }] },
    community: { top: "22%", left: -205, transform: [{ rotate: "-5deg" }] },
    connection: { top: -108, left: "18%", transform: [{ rotate: "3deg" }] },
    profile: { top: 28, right: -158, transform: [{ rotate: "9deg" }] },
    quiet: {
      top: "16%",
      right: -190,
      opacity: theme.colors.fenMotifSoftOpacity,
      transform: [{ rotate: "-4deg" }],
    },
    motifCompact: {
      width: 108,
      height: 108,
      top: 2,
      left: 2,
      right: undefined,
      opacity: theme.colors.fenMotifCompactOpacity,
      transform: [{ rotate: "0deg" }],
    },
    vector: { width: "100%", height: "100%" },
    vectorQuiet: { opacity: 0.82 },
    vectorCompact: { opacity: 1 },
    tabFlourish: {
      position: "absolute",
      width: 38,
      height: 38,
      opacity: theme.colors.fenMotifTabOpacity,
    },
  });
}
