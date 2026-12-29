/** WebGL 2 on a canvas, or null where there is none, or where the browser would draw it on the processor: light drawn that
 *  way holds up the whole page, and plain lines do instead. */
export function hardware(canvas: HTMLCanvasElement, powerPreference: "high-performance" | "low-power", alpha = true): WebGL2RenderingContext | null {
  const gl = canvas.getContext("webgl2", { alpha, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference, failIfMajorPerformanceCaveat: true });
  const named = gl?.getExtension("WEBGL_debug_renderer_info");
  return gl && !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER))) ? gl : null;
}
