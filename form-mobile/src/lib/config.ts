import Constants from "expo-constants";
import { Platform } from "react-native";
import { backendURL } from "./model";

const configuredURL = Constants.expoConfig?.extra?.studioBackendUrl;
const metroHost = Constants.expoConfig?.hostUri?.split(":")[0];
const defaultURL =
  Platform.OS === "android"
    ? metroHost
      ? `http://${metroHost}:8504`
      : "http://10.0.2.2:8504"
    : metroHost
      ? `http://${metroHost}:8504`
      : "http://localhost:8504";

export const BACKEND_URL = backendURL(
  typeof configuredURL === "string" && configuredURL.trim()
    ? configuredURL
    : defaultURL,
);
