// Where the app downloads from: the Hugging Face Hub, which every catalog file URL and remote
// manifold search names, and the CDN its resolve URLs redirect large files to. The hosted CSP's
// connect-src lists these and Neuronpedia, nothing else (check-runtime-lock.mjs,
// check-hosted-build.mjs and verify-hosted-deployment.mjs compare it).
export const huggingFaceOrigin = "https://huggingface.co";
export const huggingFaceRedirectOrigins = ["https://us.aws.cdn.hf.co"];
const neuronpediaOrigin = "https://www.neuronpedia.org";
const neuronLensDataOrigin = "https://data.neuron-lens.com";

/** The hosted CSP's connect-src origins, sorted, after `'self'`. */
export function hostedConnectOrigins() {
  return [neuronLensDataOrigin, huggingFaceOrigin, ...huggingFaceRedirectOrigins, neuronpediaOrigin].sort();
}
