/**
 * Reading the address Supabase sends the user back to, after "Continue with Google" or after
 * tapping a link in a Supabase email (password recovery, magic link, invitation).
 *
 * Supabase appends its answer to the address in the part after "#" (or, for some errors,
 * after "?"), for example
 *   ctpatinspection://auth-callback#access_token=...&refresh_token=...&expires_in=3600
 * an email link adds what it was for:
 *   ctpatinspection://auth-callback#access_token=...&refresh_token=...&type=recovery
 * and when something went wrong (refused, or an email link that expired or was used):
 *   ctpatinspection://auth-callback#error=access_denied&error_code=otp_expired&error_description=...
 */

/** What an email link was for. Google sign-in returns no type. */
export type AuthLinkType = 'recovery' | 'magiclink' | 'invite' | 'signup' | 'email_change' | string;

export interface AuthRedirect {
  accessToken?: string;
  refreshToken?: string;
  /** Set for email links only. */
  type?: AuthLinkType;
  /** Present when Supabase or Google reported a problem. */
  error?: string;
  /** Supabase's short code for the problem, e.g. "otp_expired". */
  errorCode?: string;
}

/** Email links after which the user must choose a password before using the app. */
export const linkNeedsNewPassword = (type?: AuthLinkType): boolean => type === 'recovery' || type === 'invite';

/** A message a driver can act on, for a problem reported in a returned link. */
export const describeLinkError = (redirect: AuthRedirect): string => {
  if (redirect.errorCode === 'otp_expired') {
    return 'This link has expired or was already used. Ask for a new one, or use "Forgot password?" to get a code.';
  }
  return redirect.error ?? 'The link could not be used. Please try again.';
};

/** The sign-in came back without a usable session. */
export class OAuthRedirectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OAuthRedirectError';
  }
}

const decode = (text: string) => {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
};

const parseParameters = (text: string): Record<string, string> => {
  const parameters: Record<string, string> = {};
  for (const pair of text.split('&')) {
    if (!pair) continue;
    const separator = pair.indexOf('=');
    const key = decode(separator === -1 ? pair : pair.slice(0, separator));
    parameters[key] = separator === -1 ? '' : decode(pair.slice(separator + 1));
  }
  return parameters;
};

export const parseAuthRedirect = (url: string): AuthRedirect => {
  const hashStart = url.indexOf('#');
  const hash = hashStart === -1 ? '' : url.slice(hashStart + 1);
  const beforeHash = hashStart === -1 ? url : url.slice(0, hashStart);
  const queryStart = beforeHash.indexOf('?');
  const query = queryStart === -1 ? '' : beforeHash.slice(queryStart + 1);

  // The fragment wins: that is where the tokens are.
  const parameters = { ...parseParameters(query), ...parseParameters(hash) };

  return {
    accessToken: parameters.access_token || undefined,
    refreshToken: parameters.refresh_token || undefined,
    type: parameters.type || undefined,
    error: parameters.error_description || parameters.error || undefined,
    errorCode: parameters.error_code || undefined,
  };
};
