const form = document.querySelector("#reset-form");
const newPassword = document.querySelector("#new-password");
const confirmPassword = document.querySelector("#confirm-password");
const message = document.querySelector("#form-message");
const submitButton = document.querySelector("#update-password");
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

function showMessage(text, success = false) {
  message.textContent = text;
  message.className = success ? "form-message success" : "form-message";
}

if (!authReady) {
  submitButton.disabled = true;
  showMessage("Password reset is temporarily unavailable. Please try again later.");
} else {
  submitButton.disabled = false;
  showMessage("");
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!authReady) return;
  showMessage("");

  if (newPassword.value.length < 6) {
    showMessage("Password must be at least 6 characters.");
    newPassword.focus();
    return;
  }
  if (newPassword.value !== confirmPassword.value) {
    showMessage("The passwords do not match.");
    confirmPassword.focus();
    return;
  }

  submitButton.disabled = true;
  try {
    const { error } = await supabase.auth.updateUser({ password: newPassword.value });
    if (error) throw error;
    form.reset();
    showMessage("Your password has been updated. You can now sign in.", true);
  } catch (error) {
    showMessage(error.message || "Could not update your password. Request a new reset link and try again.");
  } finally {
    submitButton.disabled = false;
  }
});
