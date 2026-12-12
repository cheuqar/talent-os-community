export default {
  serverExternalPackages: [
    "better-sqlite3",
    "@earendil-works/pi-ai",
    "@aws-sdk/client-bedrock-runtime",
  ],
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
