// Founder-approved public support/privacy contact. Do not add inbox credentials.
export const FEN_CONTACT_EMAIL = "james.antony.lee11@gmail.com";

export function fenContactLink(subject: string): `mailto:${string}` {
  return `mailto:${FEN_CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`;
}
