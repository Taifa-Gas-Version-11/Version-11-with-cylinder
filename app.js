const form = document.querySelector("#login-form");
const email = document.querySelector("#email");
const password = document.querySelector("#password");
const message = document.querySelector("#form-message");

form.addEventListener("submit", (event) => {
  event.preventDefault();
  message.className = "form-message";

  if (!email.validity.valid) {
    message.textContent = "Enter a valid email address.";
    email.focus();
    return;
  }

  if (password.value.length < 6) {
    message.textContent = "Password must be at least 6 characters.";
    password.focus();
    return;
  }

  message.classList.add("success");
  message.textContent = "Demo sign-in successful. Connect Supabase to enable real accounts.";
});

document.querySelector("#forgot-password").addEventListener("click", (event) => {
  event.preventDefault();
  message.className = "form-message";
  message.textContent = "Password reset requires an authentication provider.";
});

document.querySelector("#create-account").addEventListener("click", (event) => {
  event.preventDefault();
  message.className = "form-message";
  message.textContent = "Account creation requires an authentication provider.";
});
