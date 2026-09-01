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

export type BrandedSceneVariant =
  | "neighborhood"
  | "outreach"
  | "community"
  | "connection"
  | "profile"
  | "quiet";

const artworkByScene: Record<BrandedSceneVariant, BotanicalArtworkVariant> = {
  neighborhood: "topRight",
  outreach: "topRight",
  community: "leftEdge",
  connection: "upperFade",
  profile: "lowerRight",
  quiet: "centeredSoft",
};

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

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.scene, compact && styles.sceneCompact]}
    >
      <CommunityMotif variant={variant} compact={compact} />
      <BotanicalArtwork variant={artworkByScene[variant]} compact={compact} />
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
    <View style={[styles.artworkFrame, styles[variant], compact && styles.artworkCompact]}>
      <Image source={brandMark} style={styles.artworkImage} resizeMode="cover" />
    </View>
  );
}

export function CommunityMotif({
  variant = "community",
  compact = false,
}: {
  variant?: BrandedSceneVariant;
  compact?: boolean;
}) {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const placement = {
    neighborhood: styles.neighborhoodMotif,
    outreach: styles.outreachMotif,
    community: styles.communityMotif,
    connection: styles.connectionMotif,
    profile: styles.profileMotif,
    quiet: styles.quietMotif,
  }[variant];

  return (
    <View style={[styles.motif, placement, compact && styles.motifCompact]}>
      <View style={styles.radiusRing} />
      <View style={styles.radiusRingInner} />
      <View style={styles.boundaryOne} />
      <View style={styles.boundaryTwo} />
      <View style={styles.connectionPath} />
      <View style={[styles.communityNode, styles.nodeOne]} />
      <View style={[styles.communityNode, styles.nodeTwo]} />
      <View style={[styles.communityNode, styles.nodeThree]} />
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
      <View style={styles.tabRadiusRing} />
      <View style={styles.tabConnectionPath} />
      <View style={styles.tabNode} />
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
    scene: {
      ...StyleSheet.absoluteFillObject,
      overflow: "hidden",
    },
    sceneCompact: {
      width: 96,
      height: 96,
      left: "50%",
      marginLeft: -48,
      right: undefined,
      bottom: undefined,
    },
    artworkFrame: {
      position: "absolute",
      width: 340,
      height: 440,
      borderRadius: 170,
      overflow: "hidden",
      opacity: theme.colors.botanicalArtOpacity,
      backgroundColor: theme.colors.botanicalHalo,
    },
    artworkImage: { width: "100%", height: "100%" },
    topRight: { top: -210, right: -220, transform: [{ rotate: "-12deg" }] },
    lowerRight: { top: 150, right: -220, transform: [{ rotate: "10deg" }] },
    leftEdge: { top: "34%", left: -250, transform: [{ rotate: "14deg" }] },
    upperFade: { top: -285, left: "18%", transform: [{ rotate: "6deg" }] },
    centeredSoft: {
      width: 300,
      height: 360,
      borderRadius: 150,
      top: "23%",
      left: "50%",
      marginLeft: -150,
      opacity: theme.colors.botanicalArtSoftOpacity,
      transform: [{ rotate: "-5deg" }],
    },
    artworkCompact: {
      width: 76,
      height: 76,
      borderRadius: 38,
      top: 10,
      right: 8,
      left: 12,
      marginLeft: 0,
      opacity: theme.colors.botanicalArtSoftOpacity,
      transform: [{ rotate: "-8deg" }],
    },
    motif: {
      position: "absolute",
      width: 320,
      height: 250,
      opacity: theme.colors.communityMotifOpacity,
    },
    neighborhoodMotif: { top: 18, left: -72, transform: [{ rotate: "-7deg" }] },
    outreachMotif: { top: 30, right: -58, transform: [{ rotate: "8deg" }] },
    communityMotif: { top: "29%", left: -84, transform: [{ rotate: "-4deg" }] },
    connectionMotif: { top: 36, left: "17%", transform: [{ rotate: "3deg" }] },
    profileMotif: { top: 92, right: -64, transform: [{ rotate: "9deg" }] },
    quietMotif: { top: "18%", right: -92, opacity: theme.colors.communityMotifSoftOpacity },
    motifCompact: {
      width: 94,
      height: 94,
      top: 1,
      left: 1,
      right: undefined,
      opacity: theme.colors.communityMotifCompactOpacity,
      transform: [{ rotate: "-5deg" }],
    },
    radiusRing: {
      position: "absolute",
      width: 176,
      height: 176,
      borderRadius: 88,
      borderWidth: 1,
      borderColor: theme.colors.communityLine,
      top: 28,
      left: 72,
    },
    radiusRingInner: {
      position: "absolute",
      width: 96,
      height: 96,
      borderRadius: 48,
      borderWidth: 1,
      borderColor: theme.colors.communityLineSoft,
      top: 68,
      left: 112,
    },
    boundaryOne: {
      position: "absolute",
      width: 230,
      height: 1,
      backgroundColor: theme.colors.communityLineSoft,
      top: 82,
      left: 10,
      transform: [{ rotate: "-18deg" }],
    },
    boundaryTwo: {
      position: "absolute",
      width: 190,
      height: 1,
      backgroundColor: theme.colors.communityLine,
      top: 158,
      left: 82,
      transform: [{ rotate: "24deg" }],
    },
    connectionPath: {
      position: "absolute",
      width: 112,
      height: 1,
      backgroundColor: theme.colors.communityLineStrong,
      top: 118,
      left: 104,
      transform: [{ rotate: "-9deg" }],
    },
    communityNode: {
      position: "absolute",
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: theme.colors.communityNode,
      borderWidth: 1,
      borderColor: theme.colors.bg,
    },
    nodeOne: { top: 104, left: 106 },
    nodeTwo: { top: 123, left: 207 },
    nodeThree: { top: 74, left: 155, width: 5, height: 5 },
    tabFlourish: {
      position: "absolute",
      width: 38,
      height: 38,
      alignItems: "center",
      justifyContent: "center",
    },
    tabRadiusRing: {
      position: "absolute",
      width: 36,
      height: 36,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: theme.colors.communityLineStrong,
    },
    tabConnectionPath: {
      position: "absolute",
      width: 20,
      height: 1,
      backgroundColor: theme.colors.communityLine,
      transform: [{ rotate: "-28deg" }],
    },
    tabNode: {
      position: "absolute",
      width: 4,
      height: 4,
      borderRadius: 2,
      right: 5,
      top: 8,
      backgroundColor: theme.colors.communityNode,
    },
    tabFlourishImage: {
      width: 26,
      height: 26,
      borderRadius: 13,
      opacity: theme.colors.botanicalArtSoftOpacity,
    },
    markFrame: {
      backgroundColor: "#FFFFFF", borderColor: theme.colors.brandGreenSoft,
      borderWidth: 1, alignItems: "center", justifyContent: "center", overflow: "hidden",
    },
    markSubtle: { opacity: 0.6 },
  });
}
