import { saveGitHubImage } from "./fotos-github.mjs";

const form = document.querySelector("#editor");
const target = document.querySelector("#target");
const file = document.querySelector("#file");
const preview = document.querySelector("#preview");
const save = document.querySelector("#save");
const status = document.querySelector("#status");
const token = document.querySelector("#github-token");
const commitLink = document.querySelector("#github-commit");
const local = ["127.0.0.1", "localhost"].includes(location.hostname);
const images = new Map();
const savedPreviews = new Map();
let previewUrl = "";

document.querySelector("#github-access").hidden = local;
token.required = !local;

function targetPreview() {
  const image = savedPreviews.get(target.value);
  return image ? URL.createObjectURL(image) : images.get(target.value);
}

function updatePreview(url = "") {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = url.startsWith("blob:") ? url : "";
  preview.hidden = !url;
  if (url) preview.src = url;
  else preview.removeAttribute("src");
}

function addOptions(label, items) {
  const group = document.createElement("optgroup");
  group.label = label;
  for (const [key, name, url] of items) {
    group.append(new Option(name, key));
    images.set(key, url || "");
  }
  target.append(group);
}

async function loadEditor() {
  try {
    const response = await fetch("./data/menu.json", { cache: "no-cache" });
    if (!response.ok) throw new Error();
    const { products, extras, operationConfig = {} } = await response.json();
    addOptions("Carta y pagos", [
      ["hero", "Portada principal", operationConfig.heroImage],
      ["qr", "Código QR de pago", operationConfig.qrImage]
    ]);
    const covers = new Map((operationConfig.categoryCovers || []).map(item => [item.category_id, item.image_url]));
    const categories = [...new Set(products.map(product => product.categoria_id))];
    addOptions("Portadas de categorías", categories.map(id => [`cover/${id}`, id.replaceAll("-", " "), covers.get(id)]));
    for (const category of categories) {
      addOptions(category.replaceAll("-", " "), products
        .filter(product => product.categoria_id === category)
        .map(product => [`product/${product.producto_id}`, product.nombre, product.imagen]));
    }
    addOptions("Extras", extras.map(extra => [`extra/${extra.extra_id}`, extra.nombre, extra.imagen]));
    target.disabled = false;
    save.disabled = false;
    updatePreview(images.get(target.value));
  } catch {
    status.textContent = "No se pudo abrir el catálogo local.";
  }
}

target.addEventListener("change", () => {
  file.value = "";
  status.textContent = "";
  updatePreview(targetPreview());
});

file.addEventListener("change", () => {
  const selected = file.files[0];
  updatePreview(selected ? URL.createObjectURL(selected) : targetPreview());
  status.textContent = "";
});

async function encodeImage(selected, isQr) {
  if (selected.size > 20 * 1024 * 1024) throw new Error("Selecciona un archivo de hasta 20 MB.");
  const bitmap = await createImageBitmap(selected).catch(() => {
    throw new Error("No se pudo abrir el archivo como imagen.");
  });
  try {
    const scale = Math.min(1, (isQr ? 1400 : 1600) / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    context.imageSmoothingEnabled = !isQr;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", isQr ? .98 : .84));
    if (blob?.type !== "image/webp" || blob.size > 2 * 1024 * 1024) {
      throw new Error("No se pudo convertir la imagen a WebP de hasta 2 MB.");
    }
    return blob;
  } finally {
    bitmap.close();
  }
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  const destination = target.value;
  const selected = file.files[0];
  if (!selected || !images.has(destination)) return;
  target.disabled = file.disabled = save.disabled = token.disabled = true;
  status.textContent = "Guardando…";
  commitLink.hidden = true;
  try {
    const image = await encodeImage(selected, destination === "qr");
    if (local) {
      const response = await fetch(`./api/menu-image/${destination}`, { method: "PUT", body: image });
      if (!response.ok) throw new Error(await response.text());
      const { imageUrl } = await response.json();
      images.set(destination, imageUrl);
      status.textContent = "Foto guardada en la carta.";
    } else {
      const { imageUrl, commitUrl } = await saveGitHubImage(token.value.trim(), destination, image);
      images.set(destination, imageUrl);
      savedPreviews.set(destination, image);
      commitLink.href = commitUrl;
      commitLink.hidden = false;
      status.textContent = "Foto guardada en GitHub. La carta se actualizará cuando Pages publique el commit.";
    }
    updatePreview(targetPreview());
    file.value = "";
  } catch (error) {
    status.textContent = error.message || "No se pudo guardar la foto.";
  } finally {
    target.disabled = file.disabled = save.disabled = token.disabled = false;
  }
});

void loadEditor();
