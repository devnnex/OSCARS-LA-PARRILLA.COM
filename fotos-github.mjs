const repository = "devnnex/OSCARS-LA-PARRILLA.COM";
const branch = "main";
const menuPath = "data/menu.json";

async function graphql(token, query, variables) {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
    redirect: "error",
    signal: AbortSignal.timeout(20000)
  });
  const result = await response.json();
  if (response.status === 401) throw new Error("GitHub rechazó el token. Revisa que siga vigente.");
  if (!response.ok || result.errors?.length) {
    throw new Error(result.errors?.[0]?.message || result.message || `Error de GitHub (${response.status}).`);
  }
  return result.data;
}

function encodeBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

function setMenuImage(menu, target, imageUrl) {
  if (target === "hero" || target === "qr") {
    menu.operationConfig ??= {};
    menu.operationConfig[target === "hero" ? "heroImage" : "qrImage"] = imageUrl;
    return;
  }

  const [type, id] = target.split("/");
  if (type === "cover" && menu.products.some(product => product.categoria_id === id)) {
    menu.operationConfig ??= {};
    const covers = menu.operationConfig.categoryCovers ??= [];
    const cover = covers.find(item => item.category_id === id);
    if (cover) cover.image_url = imageUrl;
    else covers.push({ category_id: id, image_url: imageUrl });
    return;
  }
  const item = type === "product"
    ? menu.products.find(product => product.producto_id === id)
    : type === "extra" && menu.extras.find(extra => extra.extra_id === id);
  if (!item) throw new Error("El elemento ya no existe en el catálogo de GitHub.");
  item.imagen = imageUrl;
}

export async function saveGitHubImage(token, target, image) {
  const [owner, name] = repository.split("/");
  const head = await graphql(token, `
    query($owner: String!, $name: String!, $ref: String!, $path: String!) {
      repository(owner: $owner, name: $name) {
        ref(qualifiedName: $ref) {
          id
          target {
            ... on Commit {
              oid
              file(path: $path) { object { ... on Blob { text isTruncated } } }
            }
          }
        }
      }
    }`, { owner, name, ref: `refs/heads/${branch}`, path: menuPath });
  const ref = head.repository?.ref;
  const commit = ref?.target;
  const file = commit?.file?.object;
  if (!file?.text || file.isTruncated) throw new Error("GitHub no devolvió el catálogo completo.");

  const menu = JSON.parse(file.text);
  const path = `images/menu/${target.replace("/", "-")}-${crypto.randomUUID()}.webp`;
  const imageUrl = `./${path}`;
  setMenuImage(menu, target, imageUrl);
  const menuBytes = new TextEncoder().encode(JSON.stringify(menu, null, 2) + "\n");
  const result = await graphql(token, `
    mutation($input: CreateCommitOnBranchInput!) {
      createCommitOnBranch(input: $input) { commit { oid } }
    }`, {
    input: {
      branch: { id: ref.id },
      expectedHeadOid: commit.oid,
      message: { headline: "Actualizar foto de la carta" },
      fileChanges: {
        additions: [
          { path, contents: encodeBase64(await image.arrayBuffer()) },
          { path: menuPath, contents: encodeBase64(menuBytes) }
        ]
      }
    }
  });
  const oid = result.createCommitOnBranch?.commit?.oid;
  if (!/^[a-f0-9]{40}$/i.test(oid || "")) throw new Error("GitHub no confirmó el commit.");
  return { imageUrl, commitUrl: `https://github.com/${repository}/commit/${oid}` };
}
