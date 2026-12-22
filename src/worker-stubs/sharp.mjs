// `sharp` is a native library and cannot run on Workers. Image features that need it
// (WhatsApp approval picture, stair-recipe check picture) report unavailable instead of crashing the Worker.
export default function sharp() {
  throw Error("Image rendering is not available on Cloudflare Workers.");
}
