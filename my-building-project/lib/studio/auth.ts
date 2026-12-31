export const passwordRules = [
  ["8+ characters", (value: string) => value.length >= 8],
  ["Capital letter", (value: string) => /[A-Z]/.test(value)],
  ["Small letter", (value: string) => /[a-z]/.test(value)],
  ["Number", (value: string) => /[0-9]/.test(value)],
] as const;
