// Open Studio: static (non-module) config for the hosted admin page.
// Set the public Worker URL and site key for your deployment.
const config = {
  BACKEND_URL: "",
  TURNSTILE_SITE_KEY_LOGIN: "",
  ADMIN_EMAIL: "",
};

// Freeze the config object to prevent modifications
Object.freeze(config);

// Make config available globally
window.APP_CONFIG = config;
