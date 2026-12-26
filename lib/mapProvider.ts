import { routeAiEnvValue } from "./routeAiAgent";

export type MapProvider = "svg" | "maplibre";

export type WebMapConfig = {
  provider: MapProvider;
  styleUrl: string | null;
  attribution: string | null;
  apiKey: string | null;
};

export function getWebMapConfig(): WebMapConfig {
  const providerValue =
    routeAiEnvValue("EXPO_PUBLIC_MAP_PROVIDER") ||
    routeAiEnvValue("MAP_PROVIDER") ||
    "svg";
  // Explicit opt-in only; existing configured providers and schematic fallback
  // are unchanged. No account, paid plan, or API key is required for this candidate.
  if (providerValue.toLowerCase() === "openfreemap") {
    return {
      provider: "maplibre",
      styleUrl: "https://tiles.openfreemap.org/styles/liberty",
      attribution: "OpenFreeMap © OpenMapTiles",
      apiKey: null,
    };
  }
  const provider: MapProvider = providerValue.toLowerCase() === "maplibre" ? "maplibre" : "svg";

  return {
    provider,
    styleUrl:
      routeAiEnvValue("EXPO_PUBLIC_MAP_STYLE_URL") ||
      routeAiEnvValue("MAP_STYLE_URL") ||
      null,
    attribution:
      routeAiEnvValue("EXPO_PUBLIC_MAP_ATTRIBUTION") ||
      routeAiEnvValue("MAP_ATTRIBUTION") ||
      null,
    apiKey:
      routeAiEnvValue("EXPO_PUBLIC_MAP_API_KEY") ||
      routeAiEnvValue("MAP_API_KEY") ||
      null,
  };
}

export function isMapLibreWebConfigured(config = getWebMapConfig()) {
  return config.provider === "maplibre" && !!config.styleUrl;
}
