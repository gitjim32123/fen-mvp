import { supabase } from "./supabase";

export async function requestPasswordReset(email: string, redirectTo: string) {
  const trimmed = email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) throw new Error("Enter a valid email address.");
  const { error } = await supabase.auth.resetPasswordForEmail(trimmed, { redirectTo });
  if (error) throw error;
}

export async function restoreRecoverySession(url?: string | null) {
  if (url) {
    const parsed = new URL(url);
    const hash = new URLSearchParams(parsed.hash.slice(1));
    if (hash.get("type") === "recovery" && hash.get("access_token") && hash.get("refresh_token")) {
      const { error } = await supabase.auth.setSession({
        access_token: hash.get("access_token")!, refresh_token: hash.get("refresh_token")!,
      });
      if (error) throw error;
    } else if (parsed.searchParams.get("code")) {
      const { error } = await supabase.auth.exchangeCodeForSession(parsed.searchParams.get("code")!);
      if (error) throw error;
    }
  }
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return !!data.session;
}

export async function saveRecoveredPassword(password: string, confirmation: string) {
  if (password.length < 12) throw new Error("Use at least 12 characters for your password.");
  if (password !== confirmation) throw new Error("The passwords do not match.");
  const { data, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!data.session) throw new Error("This reset link has expired. Request a new one from Sign in.");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}
