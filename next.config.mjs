export default {
  serverExternalPackages: ["better-sqlite3", "@earendil-works/pi-ai"],
  outputFileTracingExcludes: {
    "/*": [
      "./data/**/*",
      "./backups/**/*",
      "./recordings/**/*",
      "./uploads/**/*",
    ],
  },
  devIndicators: false,
};
