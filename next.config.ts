import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pdf-parse laadt zijn pdf.js-bundel via een dynamische require; laat
  // Next.js dit native via Node vereisen in plaats van te bundelen.
  serverExternalPackages: ["pdf-parse"],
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
