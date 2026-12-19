// Vercel function: GET /api/config. The logic lives in server/ so Railway and Vercel behave the same.
import { getService } from "../server/lib/runtime.mjs";
import { serveApi } from "../server/lib/http.mjs";

export default function handler(req, res) {
  return serveApi(getService(), "config", req, res);
}
