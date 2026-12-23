// Starts the web server. Usage: npm run web
import { createWebServer } from "./server.ts";

const port = Number(process.env.PORT ?? 4700);

// 127.0.0.1 means that other computers on the network cannot connect.
createWebServer().listen(port, "127.0.0.1", () => {
  console.log(`OfferGuard is running at http://localhost:${port} (press Ctrl+C to stop)`);
});
