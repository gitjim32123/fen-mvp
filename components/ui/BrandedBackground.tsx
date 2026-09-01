import { ReactNode, useMemo } from "react";
import { Image, StyleSheet, View } from "react-native";
import { useTheme } from "./ThemeProvider";
import type { Theme } from "./theme";

const brandMark = require("../../assets/images/fen-app-icon.png");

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

function createStyles(theme: Theme) {
  return StyleSheet.create({
    shell: { flex: 1, backgroundColor: theme.colors.bg, overflow: "hidden" },
    content: { flex: 1 },
    atmosphere: { ...StyleSheet.absoluteFillObject, overflow: "hidden" },
    greenGlow: {
      position: "absolute", width: 520, height: 520, borderRadius: 260,
      top: -330, right: -170, backgroundColor: theme.colors.brandGlow,
    },
    floralGlow: {
      position: "absolute", width: 420, height: 420, borderRadius: 210,
      bottom: -310, left: -230, backgroundColor: theme.colors.floralGlow,
    },
    markFrame: {
      backgroundColor: "#FFFFFF", borderColor: theme.colors.brandGreenSoft,
      borderWidth: 1, alignItems: "center", justifyContent: "center", overflow: "hidden",
    },
    markSubtle: { opacity: 0.72 },
  });
}
