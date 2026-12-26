import { supabase } from "./supabase";

export type ContactBlockState = { blockedByMe: boolean; contactRestricted: boolean };

async function requireActor(otherUserId: string) {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw error;
  if (!user) throw new Error("Sign in to manage blocked people.");
  if (!otherUserId || otherUserId === user.id) throw new Error("Choose another person to block.");
  return user.id;
}

export async function getContactBlockState(otherUserId: string): Promise<ContactBlockState> {
  const actor = await requireActor(otherUserId);
  const [own, restriction] = await Promise.all([
    supabase.from("blocks").select("id").eq("blocker_id", actor).eq("blocked_id", otherUserId).maybeSingle(),
    supabase.rpc("is_contact_blocked", { p_other_user: otherUserId }),
  ]);
  if (own.error) throw own.error;
  if (restriction.error) throw restriction.error;
  if (typeof restriction.data !== "boolean") throw new Error("Contact restriction could not be checked.");
  return { blockedByMe: !!own.data, contactRestricted: restriction.data };
}

export async function blockPerson(otherUserId: string) {
  const actor = await requireActor(otherUserId);
  const { error } = await supabase.from("blocks").insert([{ blocker_id: actor, blocked_id: otherUserId }]);
  if (error && error.code !== "23505") throw error;
  const state = await getContactBlockState(otherUserId);
  if (!state.blockedByMe || !state.contactRestricted) throw new Error("The block was not confirmed. Please try again.");
  return state;
}

export async function unblockPerson(otherUserId: string) {
  const actor = await requireActor(otherUserId);
  const { error } = await supabase.from("blocks").delete().eq("blocker_id", actor).eq("blocked_id", otherUserId);
  if (error) throw error;
  const state = await getContactBlockState(otherUserId);
  if (state.blockedByMe) throw new Error("Removing the block was not confirmed. Please try again.");
  return state;
}
