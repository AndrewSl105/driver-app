// Extends app.json. The GitHub Pages build serves the app from a sub-path, so it sets EXPO_BASE_URL
// (e.g. /driver-app/app) at export time; experiments.baseUrl only affects `expo export`, not `expo start`.
module.exports = ({ config }) => ({
  ...config,
  experiments: {
    ...config.experiments,
    ...(process.env.EXPO_BASE_URL ? { baseUrl: process.env.EXPO_BASE_URL } : {}),
  },
});
