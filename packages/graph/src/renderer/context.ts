// WebGL2 context acquisition, driver probe, blend state, and context-loss
// tracking. Split out of renderer.ts per the 200-line module budget.

export class ContextTracker {
  readonly gl: WebGL2RenderingContext;
  private readonly canvas: HTMLCanvasElement;

  // Track WebGL context loss via canvas events instead of polling
  // gl.isContextLost() in the per-frame path (which would add a sync query every
  // redraw). While lost, every GL call is a safe no-op but would be wasted work,
  // so render()/resize()/uploads bail out early. The owning app is responsible
  // for rebuilding the renderer on context restore.
  lost = false;
  private readonly onContextLost = (e: Event) => {
    e.preventDefault(); // allow the context to be restored
    this.lost = true;
  };
  private readonly onContextRestored = () => {
    this.lost = false;
    // WebGL objects are invalid after restoration. The owning view must call
    // rebuildResources() before the next render.
    this.resourcesNeedRebuild = true;
  };

  resourcesNeedRebuild = false;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2");
    if (!gl) throw new Error("GraphRenderer: WebGL2 is not available");
    this.gl = gl;
    this.canvas = canvas;

    // Diagnostic probe: a "webgl2" context can be returned even when the
    // underlying driver only accepts GLSL ES 1.00 — which makes #version 300 es
    // fail to compile with a null info log. Surface the truth before linking.
    const isWebGL2 =
      typeof WebGL2RenderingContext !== "undefined" &&
      gl instanceof WebGL2RenderingContext;
    console.debug("[graph] WebGL2 context probe", {
      isWebGL2,
      version: String(gl.getParameter(gl.VERSION)),
      shadingLanguage: String(gl.getParameter(gl.SHADING_LANGUAGE_VERSION)),
      renderer: String(gl.getParameter(gl.RENDERER)),
      vendor: String(gl.getParameter(gl.VENDOR)),
      contextLost: gl.isContextLost(),
    });
    // Context-loss tracking so the hot path can bail without per-frame GL queries.
    this.lost = gl.isContextLost();
    canvas.addEventListener("webglcontextlost", this.onContextLost, false);
    canvas.addEventListener(
      "webglcontextrestored",
      this.onContextRestored,
      false,
    );
    // Premultiplied-alpha compositing: transparent clear + dimmed hover edges blend correctly.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // Transparent clear — geometry only; app theme shows through.
    gl.clearColor(0, 0, 0, 0);
  }

  dispose(): void {
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.canvas.removeEventListener(
      "webglcontextrestored",
      this.onContextRestored,
    );
  }
}
