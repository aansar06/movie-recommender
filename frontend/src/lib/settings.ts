/**
 * The frontend's tunable numbers, in one place (plan Section 19). Unlike
 * env.ts these are not secrets or per-environment values, so they live in code.
 */
export const settings = {
  // Matches minimum_password_length in supabase/config.toml (plan Section 21, A46).
  minPasswordLength: 8,
  // How long "Send again" stays disabled after each sign-up email (A52).
  sendAgainCooldownSeconds: 60,
  // /set-password works only this long after signing in with an emailed link (A53).
  setPasswordLinkWindowMinutes: 15,
} as const
