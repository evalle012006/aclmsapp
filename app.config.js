// Picks the LMS server per build (eas.json build profile env APP_ENV):
//   production (store builds)        -> https://lms.ambercashph.com
//   staging (development / preview)  -> https://lmsv2.ambercashph.com  (default, also for local runs)
// The passkey domain (iOS associatedDomains) follows the same server.
// EXPO_PUBLIC_API_BASE_URL still overrides the API address for local testing (src/services/api.ts).
const HOSTS = { production: "lms.ambercashph.com", staging: "lmsv2.ambercashph.com" };

module.exports = ({ config }) => {
  const env = process.env.APP_ENV === "production" ? "production" : "staging";
  const host = HOSTS[env];
  return {
    ...config,
    ios: { ...config.ios, associatedDomains: [`webcredentials:${host}`] },
    extra: { ...config.extra, appEnv: env, apiBaseUrl: `https://${host}/api` },
  };
};
