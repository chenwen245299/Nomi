// Background removal runs off the main thread: ONNX inference would otherwise
// freeze the whole window for seconds. The page posts the image and a plain
// (cloneable) config; this worker reports model-download progress and returns
// the cut-out PNG.
import { removeBackground, type Config } from "@imgly/background-removal";

interface RemoveBgRequest {
  file: Blob;
  config: Omit<Config, "progress">;
}

self.onmessage = async (event: MessageEvent<RemoveBgRequest>) => {
  const { file, config } = event.data;
  try {
    const blob = await removeBackground(file, {
      ...config,
      progress: (key: string, current: number, total: number) => {
        if (key.startsWith("fetch:")) {
          self.postMessage({ type: "progress", key, current, total });
        }
      },
    });
    self.postMessage({ type: "success", blob });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    self.postMessage({ type: "error", error: message });
  }
};
