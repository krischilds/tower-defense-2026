import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FORCE_WEBGL } from '../src/config';
import { createRenderer } from '../src/render/renderer';

const mocks = vi.hoisted(() => ({
  init: vi.fn(),
  dispose: vi.fn(),
  construct: vi.fn(),
}));

vi.mock('three/webgpu', () => ({
  WebGPURenderer: class {
    init = mocks.init;
    dispose = mocks.dispose;

    constructor(options: unknown) {
      mocks.construct(options);
    }
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.init.mockResolvedValue(undefined);
  mocks.dispose.mockResolvedValue(undefined);
});

describe('renderer initialization', () => {
  it('passes the configured WebGL setting without requiring navigator.gpu', async () => {
    const canvas = {} as HTMLCanvasElement;
    const renderer = await createRenderer(canvas);

    expect(mocks.construct).toHaveBeenCalledWith({
      canvas,
      antialias: true,
      forceWebGL: FORCE_WEBGL,
    });
    expect(mocks.init).toHaveBeenCalledOnce();
    expect(renderer).toBeDefined();
  });

  it('surfaces initialization errors and disposes the renderer', async () => {
    const error = new Error('No graphics backend available');
    mocks.init.mockRejectedValueOnce(error);

    await expect(createRenderer({} as HTMLCanvasElement)).rejects.toBe(error);
    expect(mocks.dispose).toHaveBeenCalledOnce();
  });

  it('reports a cleanup failure without hiding the initialization error', async () => {
    const error = new Error('Initialization failed');
    const cleanupError = new Error('Cleanup failed');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.init.mockRejectedValueOnce(error);
    mocks.dispose.mockRejectedValueOnce(cleanupError);

    await expect(createRenderer({} as HTMLCanvasElement)).rejects.toBe(error);
    expect(log).toHaveBeenCalledWith('Unable to dispose renderer after initialization failure:', cleanupError);
    log.mockRestore();
  });
});
