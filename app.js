const form = document.querySelector("#login-form");
const email = document.querySelector("#email");
const password = document.querySelector("#password");
const message = document.querySelector("#form-message");
const submitButton = document.querySelector("#submit-button");
const googleSignInButton = document.querySelector("#google-sign-in");
const forgotPassword = document.querySelector("#forgot-password");
const createAccount = document.querySelector("#create-account");
const formTitle = document.querySelector("#form-title");
const signupCopy = document.querySelector("#signup-copy");
const authReady = Boolean(
  window.supabase?.createClient &&
    window.SUPABASE_CONFIG?.url &&
    window.SUPABASE_CONFIG?.publishableKey,
);
const supabase = authReady
  ? window.supabase.createClient(
      window.SUPABASE_CONFIG.url,
      window.SUPABASE_CONFIG.publishableKey,
    )
  : null;

let mode = "signin";

function showMessage(text, success = false) {
  message.textContent = text;
  message.className = success ? "form-message success" : "form-message";
}

if (!authReady) {
  submitButton.disabled = true;
  googleSignInButton.disabled = true;
  forgotPassword.setAttribute("aria-disabled", "true");
  createAccount.setAttribute("aria-disabled", "true");
  showMessage("Sign-in is temporarily unavailable. Please try again later.");
} else {
  submitButton.disabled = false;
  googleSignInButton.disabled = false;
  showMessage("");
}

if (authReady) {
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN") {
      window.location.assign(new URL("operations.html", window.location.href).href);
    }
  });
}

function setMode(nextMode) {
  mode = nextMode;
  const isSignup = mode === "signup";
  formTitle.textContent = isSignup ? "Create your account" : "Sign in";
  submitButton.textContent = isSignup ? "Create account" : "Sign in";
  password.autocomplete = isSignup ? "new-password" : "current-password";
  forgotPassword.hidden = isSignup;
  signupCopy.firstChild.textContent = isSignup
    ? "Already have an account? "
    : "New to DREAMS TAIFA GAS SYSTEM? ";
  createAccount.textContent = isSignup ? "Sign in" : "Create an account";
  showMessage("");
}

function validEmail() {
  if (email.validity.valid) return true;
  showMessage("Enter a valid email address.");
  email.focus();
  return false;
}

googleSignInButton.addEventListener("click", async () => {
  if (!authReady) return;
  showMessage("");
  googleSignInButton.disabled = true;
  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: new URL("operations.html", window.location.href).href },
    });
    if (error) throw error;
  } catch (error) {
    showMessage(error.message || "Google sign-in failed. Please try again.");
  } finally {
    googleSignInButton.disabled = false;
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  showMessage("");

  if (!validEmail()) return;
  if (password.value.length < 6) {
    showMessage("Password must be at least 6 characters.");
    password.focus();
    return;
  }

  submitButton.disabled = true;
  try {
    if (mode === "signup") {
      const { data, error } = await supabase.auth.signUp({
        email: email.value.trim(),
        password: password.value,
        options: {
          emailRedirectTo: new URL("operations.html", window.location.href).href,
        },
      });
      if (error) throw error;
      showMessage(
        data.session
          ? "Your account is ready. You are signed in."
          : "Check your email for a confirmation link to finish creating your account.",
        true,
      );
      return;
    }

    const { error } = await supabase.auth.signInWithPassword({
      email: email.value.trim(),
      password: password.value,
    });
    if (error) throw error;
    showMessage("You are signed in successfully.", true);
  } catch (error) {
    showMessage(error.message || "Authentication failed. Please try again.");
  } finally {
    submitButton.disabled = false;
  }
});

forgotPassword.addEventListener("click", async (event) => {
  event.preventDefault();
  if (!authReady) return;
  showMessage("");
  if (!validEmail()) return;

  forgotPassword.setAttribute("aria-disabled", "true");
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email.value.trim(), {
      redirectTo: new URL("reset-password.html", window.location.href).href,
    });
    if (error) throw error;
    showMessage("If an account exists for that email, a password reset link is on its way.", true);
  } catch (error) {
    showMessage(error.message || "Could not send the reset email. Please try again.");
  } finally {
    forgotPassword.removeAttribute("aria-disabled");
  }
});

createAccount.addEventListener("click", (event) => {
  event.preventDefault();
  if (!authReady) return;
  setMode(mode === "signin" ? "signup" : "signin");
});
