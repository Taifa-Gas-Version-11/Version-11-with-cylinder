# Version-11-with-cylinder

A DREAMS Taifa Gas email sign-in page with Supabase account creation and password reset. GitHub Pages publishes the `main` branch from the repository root.

## Supabase setup

The browser uses the project's public publishable key in `supabase-config.js`. Never put a Supabase service-role key in this public repository.

In Supabase:

1. Enable the Email provider under Authentication → Sign In / Providers.
2. Set the Site URL to `https://taifa-gas-version-11.github.io/Version-11-with-cylinder/`.
3. Add that URL and `https://taifa-gas-version-11.github.io/Version-11-with-cylinder/reset-password.html` to the allowed redirect URLs.
4. Configure custom SMTP under Authentication → SMTP Settings for reliable production delivery. The built-in sender is intended for limited testing.
5. To enable Google sign-in, enable the Google provider and configure its OAuth client ID and secret in Supabase. Add `https://uiqqsipuxlyycltwezya.supabase.co/auth/v1/callback` as an authorized redirect URI in Google Cloud; keep the OAuth client secret in Supabase, not this repository.

## Local preview

Open `index.html` directly or run:

```sh
python3 -m http.server 4173
```
