import init, { export_copy } from "./wasm/paperseal_web.js";

const decode = (data) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));

self.onmessage = async ({ data: args }) => {
  try {
    await init();
    const layout = JSON.stringify({ pages: args.pages, marks: args.marks });
    const result = export_copy(
      new Uint8Array(await args.id.arrayBuffer()), layout, JSON.stringify(args.options),
      args.assets.map(decode), args.raster?.map(decode)
    );
    self.postMessage({ result }, [result.buffer]);
  } catch (error) {
    self.postMessage({ error: String(error.message || error) });
  }
};
