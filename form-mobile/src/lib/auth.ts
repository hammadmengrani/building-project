import AsyncStorage from "@react-native-async-storage/async-storage";
import { request, setSession } from "./api";
import { BACKEND_URL } from "./config";

const KEY = "form.mobile.session";
export type Account = { email: string; plan: string };

/** The saved login, if the studio still accepts it. Kept while the studio is unreachable. */
export async function restoreAccount(): Promise<Account | null> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return null;
  const saved = JSON.parse(raw);
  if (saved.origin !== BACKEND_URL) return null;
  setSession(saved.origin, saved.token);
  try {
    const { user } = await request(BACKEND_URL, "/api/auth/me");
    if (!user) {
      await forgetAccount();
      return null;
    }
    return user;
  } catch {
    return saved.user;
  }
}

export async function signIn(
  mode: "login" | "signup",
  email: string,
  password: string,
): Promise<Account> {
  const config = await request(BACKEND_URL, "/api/config");
  const data = await request(
    BACKEND_URL,
    "/api/auth/" + mode,
    { email, password, client: "mobile" },
    config.token,
  );
  setSession(BACKEND_URL, data.session);
  await AsyncStorage.setItem(
    KEY,
    JSON.stringify({
      origin: BACKEND_URL,
      token: data.session,
      user: data.user,
    }),
  );
  return data.user;
}

export async function forgetAccount() {
  setSession("", "");
  await AsyncStorage.removeItem(KEY);
}

export async function signOut() {
  try {
    const config = await request(BACKEND_URL, "/api/config");
    await request(BACKEND_URL, "/api/auth/logout", {}, config.token);
  } finally {
    // The phone is logged out even if the studio cannot be reached.
    await forgetAccount();
  }
}
