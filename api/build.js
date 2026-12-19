// Vercel function: POST /api/build (the body is the game .zip).
import { getService } from "../server/lib/runtime.mjs";
import { serveApi } from "../server/lib/http.mjs";

export default function handler(req, res) {
  return serveApi(getService(), "build", req, res);
}
