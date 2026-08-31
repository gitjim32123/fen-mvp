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
