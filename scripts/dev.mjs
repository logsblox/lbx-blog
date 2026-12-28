import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const useDist = process.argv.includes("--dist");
const publicDir = resolve(root, useDist ? "dist" : "public");
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || "0.0.0.0";
const base = "/blog";

const types = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

function stripBase(urlPath) {
  const decoded = decodeURIComponent((urlPath || "/").split("?")[0]);
  if (decoded === base) return "/";
  if (decoded.startsWith(`${base}/`)) return decoded.slice(base.length) || "/";
  return null;
}

function safePath(urlPath) {
  const relative = normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, "");
  const resolved = resolve(publicDir, `.${relative.startsWith("/") ? relative : `/${relative}`}`);
  if (resolved !== publicDir && !resolved.startsWith(publicDir + sep)) {
    return null;
  }
  return resolved;
}

function resolveFile(urlPath) {
  const candidate = safePath(urlPath);
  if (!candidate) return null;

  const tries = [candidate];
  if (!extname(candidate)) {
    tries.push(`${candidate}.html`, join(candidate, "index.html"));
  }

  for (const file of tries) {
    if (existsSync(file) && statSync(file).isFile()) {
      return file;
    }
  }
  return null;
}

if (!existsSync(publicDir)) {
  console.error(`Missing ${publicDir}. Run npm run build first if you passed --dist.`);
  process.exit(1);
}

const server = createServer((req, res) => {
  const raw = req.url || "/";
  if (raw === "/" || raw.startsWith("/?")) {
    res.writeHead(302, { location: `${base}/` });
    res.end();
    return;
  }

  const stripped = stripBase(raw);
  if (stripped === null) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const file = resolveFile(stripped);
  if (!file) {
    const notFound = join(publicDir, "404.html");
    res.writeHead(404, { "content-type": "text/html; charset=utf-8" });
    if (existsSync(notFound)) {
      createReadStream(notFound).pipe(res);
    } else {
      res.end("Not found");
    }
    return;
  }

  res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" });
  createReadStream(file).pipe(res);
});

server.listen(port, host, () => {
  console.log(`Logsblox blog preview: http://127.0.0.1:${port}${base}/`);
});
