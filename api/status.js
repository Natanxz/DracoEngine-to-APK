// Vercel function: GET /api/status?id=...&run=...
import { getService } from "../server/lib/runtime.mjs";
import { serveApi } from "../server/lib/http.mjs";

export default function handler(req, res) {
  return serveApi(getService(), "status", req, res);
}
