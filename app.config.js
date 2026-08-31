const appJson = require("./app.json");

const expo = appJson.expo;

module.exports = {
  ...expo,
  extra: {
    ...expo.extra,
    ENABLE_ROUTE_QUOTES:
      process.env.ENABLE_ROUTE_QUOTES === "true" ||
      process.env.EXPO_PUBLIC_ENABLE_ROUTE_QUOTES === "true",
    ROUTE_AI_AGENT_BASE_URL:
      process.env.ROUTE_AI_AGENT_BASE_URL ||
      process.env.EXPO_PUBLIC_ROUTE_AI_AGENT_BASE_URL ||
      "http://localhost:8000",
    MAP_PROVIDER:
      process.env.MAP_PROVIDER ||
      process.env.EXPO_PUBLIC_MAP_PROVIDER ||
      "svg",
    MAP_STYLE_URL:
      process.env.MAP_STYLE_URL ||
      process.env.EXPO_PUBLIC_MAP_STYLE_URL ||
      "",
    MAP_ATTRIBUTION:
      process.env.MAP_ATTRIBUTION ||
      process.env.EXPO_PUBLIC_MAP_ATTRIBUTION ||
      "",
    MAP_API_KEY:
      process.env.MAP_API_KEY ||
      process.env.EXPO_PUBLIC_MAP_API_KEY ||
      "",
  },
};
