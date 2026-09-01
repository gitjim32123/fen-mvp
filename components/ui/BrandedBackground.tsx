import { ReactNode, useMemo } from "react";
import { Image, StyleSheet, View } from "react-native";
import { useTheme } from "./ThemeProvider";
import type { Theme } from "./theme";

const brandMark = require("../../assets/images/fen-app-icon.png");

export type BotanicalArtworkVariant =
  | "topRight"
  | "lowerRight"
  | "leftEdge"
  | "upperFade"
  | "centeredSoft";

export function BrandedAppBackground({
  children,
  artwork = "topRight",
}: {
  children: ReactNode;
  artwork?: BotanicalArtworkVariant;
}) {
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
        <BotanicalArtwork variant={artwork} />
      </View>
      <View style={styles.content}>{children}</View>
    </View>
  );
}

export function BotanicalArtwork({
  variant = "topRight",
  compact = false,
}: {
  variant?: BotanicalArtworkVariant;
  compact?: boolean;
}) {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.artworkFrame,
        styles[variant],
        compact && styles.artworkCompact,
      ]}
    >
      <Image source={brandMark} style={styles.artworkImage} resizeMode="cover" />
    </View>
  );
}

export function BrandMark({ size = 36, subtle = false }: { size?: number; subtle?: boolean }) {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.markFrame,
        { width: size, height: size, borderRadius: size / 2 },
        subtle && styles.markSubtle,
      ]}
    >
      <Image source={brandMark} style={{ width: size - 8, height: size - 8 }} resizeMode="contain" />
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
      <Image source={brandMark} style={styles.tabFlourishImage} resizeMode="cover" />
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
    artworkFrame: {
      position: "absolute",
      width: 440,
      height: 440,
      borderRadius: 220,
      overflow: "hidden",
      opacity: theme.colors.botanicalArtOpacity,
      backgroundColor: theme.colors.botanicalHalo,
    },
    artworkImage: {
      width: "100%",
      height: "100%",
    },
    topRight: { top: -210, right: -235, transform: [{ rotate: "-12deg" }] },
    lowerRight: { top: 150, right: -230, transform: [{ rotate: "10deg" }] },
    leftEdge: { top: "34%", left: -310, transform: [{ rotate: "14deg" }] },
    upperFade: { top: -285, left: "18%", transform: [{ rotate: "6deg" }] },
    centeredSoft: {
      width: 380,
      height: 380,
      borderRadius: 190,
      top: "23%",
      left: "50%",
      marginLeft: -190,
      opacity: theme.colors.botanicalArtSoftOpacity,
      transform: [{ rotate: "-5deg" }],
    },
    artworkCompact: {
      width: 64,
      height: 64,
      borderRadius: 32,
      top: -22,
      right: -18,
      left: 6,
      marginLeft: 0,
      opacity: theme.colors.botanicalArtSoftOpacity,
      transform: [{ rotate: "-8deg" }],
    },
    tabFlourish: {
      position: "absolute",
      width: 34,
      height: 34,
      borderRadius: 17,
      overflow: "hidden",
      opacity: theme.colors.botanicalArtSoftOpacity,
      backgroundColor: theme.colors.botanicalHalo,
    },
    tabFlourishImage: {
      width: "100%",
      height: "100%",
    },
    markFrame: {
      backgroundColor: "#FFFFFF", borderColor: theme.colors.brandGreenSoft,
      borderWidth: 1, alignItems: "center", justifyContent: "center", overflow: "hidden",
    },
    markSubtle: { opacity: 0.6 },
  });
}
