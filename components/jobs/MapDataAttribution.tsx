import { Link } from "expo-router";
import { Text, View } from "react-native";
import { useTheme } from "../ui/ThemeProvider";

export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";

export function MapDataAttribution({ providerCredit, kind = "travel" }: {
  providerCredit?: string | null;
  kind?: "map" | "travel";
}) {
  const { colors } = useTheme();
  const credit = providerCredit?.trim();
  const usesOpenFreeMap = kind === "map" && !!credit?.includes("OpenFreeMap");
  const extraCredit = credit && !/^(?:©|\(c\))?\s*OpenStreetMap(?: contributors)?\s*$/i.test(credit) ? credit : null;
  return (
    <View style={{ backgroundColor: colors.surface, paddingHorizontal: 10, paddingVertical: 8, gap: 4 }}>
      <Link
        href={OSM_COPYRIGHT_URL}
        accessibilityRole="link"
        accessibilityLabel="OpenStreetMap data copyright and Open Database License"
        style={{ color: colors.text, fontSize: 13, lineHeight: 19, minHeight: 32, textDecorationLine: "underline" }}
      >
        {kind === "map" ? "Map data includes " : "Travel data may include "}© OpenStreetMap contributors (ODbL)
      </Link>
      {usesOpenFreeMap ? (
        <View style={{ gap: 4 }}>
          <Link href="https://openfreemap.org/" accessibilityRole="link" accessibilityLabel="OpenFreeMap provider" style={{ color: colors.text, fontSize: 13, lineHeight: 19, textDecorationLine: "underline" }}>OpenFreeMap</Link>
          <Link href="https://openmaptiles.org/docs/terminology/attribution/" accessibilityRole="link" accessibilityLabel="OpenMapTiles attribution and license" style={{ color: colors.text, fontSize: 13, lineHeight: 19, textDecorationLine: "underline" }}>© OpenMapTiles</Link>
          {extraCredit && extraCredit !== "OpenFreeMap © OpenMapTiles" ? <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19 }}>{extraCredit}</Text> : null}
        </View>
      ) : extraCredit ? <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19 }}>{extraCredit}</Text> : null}
    </View>
  );
}
