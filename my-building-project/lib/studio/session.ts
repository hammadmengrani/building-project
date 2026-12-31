// Whether someone is logged in, shared between the account button and the pages.
export const LOGIN_REQUIRED = "studio:login-required";

let loggedIn = false;

export function setLoggedIn(value: boolean) {
  loggedIn = value;
}

/** Ask the account button to show the login window. */
export function promptLogin() {
  window.dispatchEvent(new Event(LOGIN_REQUIRED));
}

/** True when logged in; otherwise opens the login window and returns false. */
export function requireLogin() {
  if (!loggedIn) promptLogin();
  return loggedIn;
}
