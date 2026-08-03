import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pdf-parse / mammoth gebruiken Node-only APIs; niet naar de client bundelen.
  serverExternalPackages: ["pdf-parse", "mammoth"],
  turbopack: {
    resolveAlias: {
      // pdf-parse gebruikt Node-only modules (fs/http/https) die niet naar
      // de browser gebundeld kunnen worden. Extractie gebeurt alleen
      // server-side; clientcomponenten die het bestand enkel transitief
      // importeren krijgen een onschadelijke stub die nooit wordt aangeroepen.
      "pdf-parse": { browser: "./src/lib/stubs/pdf-parse-browser.ts" },
    },
  },
};

export default nextConfig;
