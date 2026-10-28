import { describe, expect, it } from "vitest";
import { GraphSim } from "../src/renderer/sim";

function createMockGL(overrides: Partial<Record<string, unknown>> = {}) {
  const extensions: Record<string, unknown> = {
    EXT_color_buffer_float: {},
    EXT_float_blend: {},
    WEBGL_debug_renderer_info: {
      UNMASKED_RENDERER_WEBGL: 0x9246,
    },
    ...(overrides.extensions as Record<string, unknown>),
  };

  const parameters: Record<number | string, unknown> = {
    0x1f01: "ANGLE (NVIDIA GeForce RTX 3080)", // gl.RENDERER
    0x9246: "NVIDIA GeForce RTX 3080", // UNMASKED_RENDERER_WEBGL
    ...(overrides.parameters as Record<number | string, unknown>),
  };

  return {
    getExtension: (name: string) => extensions[name] ?? null,
    getParameter: (pname: number) => parameters[pname] ?? "",
    createTexture: () => (overrides.failCreateTexture ? null : ({} as WebGLTexture)),
    createFramebuffer: () => (overrides.failCreateFbo ? null : ({} as WebGLFramebuffer)),
    bindTexture: () => {},
    texImage2D: () => {},
    texImage3D: () => {},
    bindFramebuffer: () => {},
    framebufferTexture2D: () => {},
    framebufferTextureLayer: () => {},
    checkFramebufferStatus: () =>
      overrides.framebufferStatus ?? 0x8cd5, // gl.FRAMEBUFFER_COMPLETE
    deleteTexture: () => {},
    deleteFramebuffer: () => {},
    RGBA32F: 0x8814,
    RGBA: 0x1908,
    FLOAT: 0x1406,
    FRAMEBUFFER: 0x8d40,
    COLOR_ATTACHMENT0: 0x8ce0,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    TEXTURE_2D: 0x0de1,
    TEXTURE_2D_ARRAY: 0x8c1a,
    RENDERER: 0x1f01,
  } as unknown as WebGL2RenderingContext;
}

describe("GraphSim.isSupported cross-platform guards", () => {
  it("rejects null or undefined context", () => {
    expect(GraphSim.isSupported(null)).toBe(false);
    expect(GraphSim.isSupported(undefined)).toBe(false);
  });

  it("accepts supported hardware WebGL2 context", () => {
    const gl = createMockGL();
    expect(GraphSim.isSupported(gl)).toBe(true);
  });

  it("rejects software rasterizers (llvmpipe, swiftshader, softpipe)", () => {
    const llvm = createMockGL({
      parameters: { 0x1f01: "llvmpipe (LLVM 15.0.7, 256 bits)" },
    });
    expect(GraphSim.isSupported(llvm)).toBe(false);

    const swift = createMockGL({
      parameters: { 0x9246: "Google SwiftShader / Software Rasterizer" },
    });
    expect(GraphSim.isSupported(swift)).toBe(false);

    const soft = createMockGL({
      parameters: { 0x1f01: "softpipe" },
    });
    expect(GraphSim.isSupported(soft)).toBe(false);
  });

  it("rejects when EXT_color_buffer_float is missing", () => {
    const gl = createMockGL({
      extensions: { EXT_color_buffer_float: null },
    });
    expect(GraphSim.isSupported(gl)).toBe(false);
  });

  it("rejects when EXT_float_blend is missing", () => {
    const gl = createMockGL({
      extensions: { EXT_float_blend: null },
    });
    expect(GraphSim.isSupported(gl)).toBe(false);
  });

  it("rejects when float FBO is incomplete", () => {
    const gl = createMockGL({
      framebufferStatus: 0x8cd6, // gl.FRAMEBUFFER_INCOMPLETE_ATTACHMENT
    });
    expect(GraphSim.isSupported(gl)).toBe(false);
  });
});
