/** What a sign-in or invite form shows after it was sent. */
export interface AuthFormState {
  error?: string;
  notice?: string;
  /** The address typed last, so a failed attempt does not empty the field. */
  email?: string;
}
