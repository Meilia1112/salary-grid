const DATABASE_NAME = "salary-grid-ledger";
const STORE_NAME = "attachments";

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function useStore(mode, action) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const request = action(transaction.objectStore(STORE_NAME));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => database.close();
  });
}

export async function saveAttachment(file) {
  const id = `image-${Date.now()}-${crypto.randomUUID?.() || Math.random().toString(16).slice(2)}`;
  const blob = await compressImage(file);
  await useStore("readwrite", (store) => store.put({ id, blob, name: file.name, type: blob.type, createdAt: Date.now() }));
  return id;
}

export function getAttachment(id) {
  return useStore("readonly", (store) => store.get(id));
}

export function deleteAttachment(id) {
  return useStore("readwrite", (store) => store.delete(id));
}

export function clearAttachments() {
  return useStore("readwrite", (store) => store.clear());
}

async function compressImage(file) {
  if (!file.type.startsWith("image/")) throw new Error("只能添加图片文件");
  const bitmap = await createImageBitmap(file);
  const maxEdge = 1600;
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => blob ? resolve(blob) : reject(new Error("图片处理失败")),
    "image/jpeg",
    0.82
  ));
}
