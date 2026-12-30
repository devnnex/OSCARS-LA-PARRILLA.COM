const http = require("http");
const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

const root = __dirname;
const port = Number(process.env.PORT || 5173);
const host = "127.0.0.1";

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".webp": "image/webp"
};

function send(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store"
  });
  res.end(body);
}

const menuPath = path.join(root, "data", "menu.json");
const uploadFolder = path.join(root, "images", "menu");
const uploadLimit = 2 * 1024 * 1024;

function imageTarget(menu, target) {
  if (target === "hero" || target === "qr") {
    menu.operationConfig ??= {};
    return { record: menu.operationConfig, field: target === "hero" ? "heroImage" : "qrImage" };
  }
  const [type, id] = target.split("/");
  if (type === "cover" && menu.products.some(product => product.categoria_id === id)) {
    menu.operationConfig ??= {};
    const covers = menu.operationConfig.categoryCovers ??= [];
    let record = covers.find(cover => cover.category_id === id);
    if (!record) {
      record = { category_id: id };
      covers.push(record);
    }
    return { record, field: "image_url" };
  }
  const record = type === "product"
    ? menu.products.find(product => product.producto_id === id)
    : menu.extras.find(extra => extra.extra_id === id);
  return record && { record, field: "imagen" };
}

async function saveMenuImage(req, res, target) {
  const localHost = /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host || "");
  if (!localHost || req.headers.origin !== `http://${req.headers.host}`) {
    send(res, 403, "Abre el editor desde el servidor local.");
    return;
  }
  const length = Number(req.headers["content-length"]);
  if (req.headers["content-type"] !== "image/webp" || !Number.isInteger(length) || length < 20 || length > uploadLimit) {
    send(res, 415, "Se requiere una imagen WebP de hasta 2 MB.");
    return;
  }
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const image = Buffer.concat(chunks);
    if (image.toString("ascii", 0, 4) !== "RIFF" ||
        image.toString("ascii", 8, 12) !== "WEBP" ||
        !["VP8 ", "VP8L", "VP8X"].includes(image.toString("ascii", 12, 16)) ||
        image.readUInt32LE(4) + 8 !== image.length) {
      send(res, 415, "El archivo no es un WebP válido.");
      return;
    }
    // Keep the two synchronous writes together so simultaneous uploads cannot lose menu changes.
    const menu = JSON.parse(fs.readFileSync(menuPath, "utf8"));
    const destination = imageTarget(menu, target);
    if (!destination) {
      send(res, 404, "Elemento de la carta desconocido.");
      return;
    }
    const filename = `${target.replace("/", "-")}-${randomUUID()}.webp`;
    const imagePath = path.join(uploadFolder, filename);
    const imageUrl = `./images/menu/${filename}`;
    const previous = destination.record[destination.field];
    destination.record[destination.field] = imageUrl;
    const menuJson = JSON.stringify(menu, null, 2) + "\n";
    const pendingMenu = `${menuPath}.tmp`;
    try {
      fs.mkdirSync(uploadFolder, { recursive: true });
      fs.writeFileSync(imagePath, image, { flag: "wx" });
      fs.writeFileSync(pendingMenu, menuJson);
      fs.renameSync(pendingMenu, menuPath);
    } catch (error) {
      fs.rmSync(imagePath, { force: true });
      fs.rmSync(pendingMenu, { force: true });
      throw error;
    }
    if (/^\.\/images\/menu\/[a-z0-9-]+\.webp$/.test(previous || "") &&
        !menuJson.includes(JSON.stringify(previous))) {
      fs.unlink(path.join(root, previous), () => {});
    }
    send(res, 200, JSON.stringify({ imageUrl }), "application/json");
  } catch (error) {
    console.error(error);
    send(res, 500, "No se pudo guardar la imagen.");
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${host}:${port}`);
  const upload = url.pathname.match(/^\/api\/menu-image\/(hero|qr|(?:product|extra|cover)\/[a-z0-9-]+)$/);
  if (req.method === "PUT" && upload) {
    void saveMenuImage(req, res, upload[1]);
    return;
  }
  if (req.method !== "GET") {
    send(res, 405, "Method not allowed");
    return;
  }

  let filePath;
  try {
    const requested = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    filePath = path.normalize(path.join(root, requested));
  } catch {
    send(res, 400, "Bad request");
    return;
  }
  if (!filePath.startsWith(root + path.sep) || filePath.endsWith(".tmp")) {
    send(res, 403, "Forbidden");
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      send(res, 404, "Not found");
      return;
    }
    send(res, 200, data, types[path.extname(filePath).toLowerCase()] || "application/octet-stream");
  });
});

server.listen(port, host, () => {
  console.log(`Oscar's Parrilla running at http://${host}:${port}/`);
});
