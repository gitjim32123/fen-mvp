import { ReactNode, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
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
        <Path
          d="M160 284 C148 247 123 214 101 184 C78 153 76 111 92 78 C108 45 141 27 177 29 C215 31 243 58 250 93 C258 130 239 158 213 178 C193 194 177 226 160 284 Z M160 75 C136 75 118 94 118 119 C118 145 136 164 160 164 C185 164 204 145 204 119 C204 94 185 75 160 75 Z"
          fill={theme.colors.fenMotifPrimary}
          fillOpacity="0.58"
          stroke={theme.colors.fenMotifPrimary}
          strokeWidth={compact ? 5 : 3.2}
          strokeLinejoin="round"
          fillRule="evenodd"
          clipRule="evenodd"
        />

        <Path
          d="M160 256 C145 218 155 187 176 160 C198 132 205 99 190 68 C182 50 193 35 207 23"
          fill="none"
          stroke={theme.colors.fenMotifSecondary}
          strokeWidth={compact ? 7 : 4.8}
          strokeLinecap="round"
        />
        <Path
          d="M173 177 C145 173 132 151 136 132 C160 136 178 152 173 177 Z"
          fill={theme.colors.fenMotifSecondary}
          stroke={theme.colors.fenMotifSecondary}
          strokeWidth={compact ? 3.5 : 2}
          strokeLinejoin="round"
        />
        <Path
          d="M179 132 C194 105 218 101 235 111 C223 137 201 149 179 132 Z"
          fill={theme.colors.fenMotifSecondary}
          stroke={theme.colors.fenMotifSecondary}
          strokeWidth={compact ? 3.5 : 2}
          strokeLinejoin="round"
        />
        <Path
          d="M190 78 C166 72 157 53 162 37 C184 42 197 57 190 78 Z"
          fill={theme.colors.fenMotifSecondary}
          stroke={theme.colors.fenMotifSecondary}
          strokeWidth={compact ? 3.5 : 2}
          strokeLinejoin="round"
        />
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
        <Path
          d="M5 23 C3 15 7 7 14 3 C20 0 27 2 32 7"
          fill="none"
          stroke={theme.colors.fenMotifPrimary}
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        <Path
          d="M14 31 C12 25 17 22 16 17 C15 13 19 10 20 6"
          fill="none"
          stroke={theme.colors.fenMotifSecondary}
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <Path
          d="M18 17 C23 13 28 14 30 17 C26 21 22 21 18 17 Z"
          fill={theme.colors.fenMotifSecondary}
          stroke={theme.colors.fenMotifSecondary}
          strokeWidth="0.8"
        />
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
