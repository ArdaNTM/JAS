async function load(path) {
  const response = await fetch(path, { redirect: "error", cache: "no-store" });
  if (!response.ok) throw new Error("Missing test asset");
  return response.arrayBuffer();
}

async function prove() {
  const [wasm, palm, landmarks] = await Promise.all([
    load("./engine.wasm"), load("./palm.onnx"), load("./landmarks.onnx"),
  ]);
  const worker = new Worker("./worker.mjs", { type: "module" });
  try {
    await new Promise((resolve, reject) => {
      worker.addEventListener("error", () => reject(new Error("Worker failed")), { once: true });
      worker.addEventListener("message", event => {
        if (event.data === "isolated-blank-graphs-passed") resolve();
        else reject(new Error("Invalid worker outcome"));
      }, { once: true });
      worker.postMessage({ wasm, palm, landmarks }, [wasm, palm, landmarks]);
    });
  } finally {
    worker.terminate();
  }
}

const resultPath = document.querySelector("meta[name=aura-result]")?.content;
try {
  await prove();
  await fetch(resultPath, { method: "POST", body: "passed", redirect: "error" });
} catch {
  await fetch(resultPath, { method: "POST", body: "failed", redirect: "error" });
}
