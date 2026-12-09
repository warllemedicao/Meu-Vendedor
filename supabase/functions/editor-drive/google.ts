export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

export function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export async function pkceChallenge(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

export async function driveConsentUrl(clientId: string, callback: string, state: string, verifier: string) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId, redirect_uri: callback, response_type: "code", state,
    scope: DRIVE_SCOPE, access_type: "offline", prompt: "consent select_account",
    code_challenge: await pkceChallenge(verifier), code_challenge_method: "S256",
  }).toString();
  return url;
}
