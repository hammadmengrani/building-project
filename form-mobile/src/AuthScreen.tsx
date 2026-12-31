import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Account, signIn } from "./lib/auth";

export default function AuthScreen({
  onDone,
  onClose,
}: {
  onDone: (account: Account) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const title = mode === "login" ? "Log in" : "Create account";
  const incomplete = !email.trim() || !password;

  async function submit() {
    if (working) return;
    if (
      mode === "signup" &&
      !(
        password.length >= 8 &&
        /[A-Z]/.test(password) &&
        /[a-z]/.test(password) &&
        /[0-9]/.test(password)
      )
    ) {
      setError(
        "Password kam se kam 8 characters ka ho, jis mein capital letter, small letter aur number ho.",
      );
      return;
    }
    setWorking(true);
    setError("");
    try {
      onDone(await signIn(mode, email.trim(), password));
    } catch (caught) {
      setError((caught as Error).message);
      setWorking(false);
    }
  }

  return (
    <SafeAreaView style={s.root}>
      <KeyboardAvoidingView
        style={s.center}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View style={s.card}>
          <Text style={s.title}>{title}</Text>
          <Text style={s.label}>Email</Text>
          <TextInput
            accessibilityLabel="Email"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            maxLength={254}
            value={email}
            onChangeText={setEmail}
            style={s.input}
          />
          <Text style={s.label}>Password</Text>
          <TextInput
            accessibilityLabel="Password"
            autoCapitalize="none"
            secureTextEntry={!showPassword}
            maxLength={128}
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={submit}
            style={s.input}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowPassword(!showPassword)}
          >
            <Text style={s.show}>
              {showPassword ? "Hide password" : "Show password"}
            </Text>
          </Pressable>
          {mode === "signup" && (
            <Text style={s.label}>
              8+ characters, capital letter, small letter aur number.
            </Text>
          )}
          {!!error && <Text style={s.error}>{error}</Text>}
          <Pressable
            accessibilityRole="button"
            disabled={working || incomplete}
            onPress={submit}
            style={[s.button, (working || incomplete) && s.off]}
          >
            <Text style={s.buttonText}>
              {working
                ? "Please wait…"
                : mode === "login"
                  ? "Log in"
                  : "Sign up"}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setMode(mode === "login" ? "signup" : "login");
              setError("");
            }}
          >
            <Text style={s.link}>
              {mode === "login"
                ? "Account nahi hai? Sign up karein"
                : "Account pehle se hai? Log in karein"}
            </Text>
          </Pressable>
          <Pressable onPress={onClose}>
            <Text style={s.back}>Back</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// Same colours as the rest of the app.
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f5f3ee" },
  center: { flex: 1, justifyContent: "center", padding: 20 },
  card: {
    backgroundColor: "#fbf8f2",
    borderWidth: 1,
    borderColor: "#ded5c8",
    borderRadius: 18,
    padding: 22,
  },
  title: { fontSize: 24, fontWeight: "700", color: "#253f38" },
  label: { fontSize: 12, color: "#77786f", marginTop: 16, marginBottom: 6 },
  input: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#c5cec3",
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    color: "#243d36",
  },
  show: {
    color: "#426b47",
    textAlign: "right",
    paddingTop: 10,
    fontSize: 13,
  },
  error: { color: "#a33a2c", fontSize: 13, marginTop: 10 },
  button: {
    backgroundColor: "#426b47",
    borderRadius: 13,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 18,
  },
  off: { opacity: 0.45 },
  buttonText: { color: "#fff", fontWeight: "600", fontSize: 15 },
  link: {
    color: "#426b47",
    textAlign: "center",
    paddingTop: 16,
    fontSize: 13,
  },
  back: { color: "#77786f", textAlign: "center", paddingTop: 14, fontSize: 13 },
});
