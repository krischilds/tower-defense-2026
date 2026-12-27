import * as THREE from 'three/webgpu';

export async function createRenderer(canvas: HTMLCanvasElement): Promise<THREE.WebGPURenderer> {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
  try {
    await renderer.init();
  } catch (error) {
    try {
      await renderer.dispose();
    } catch (disposeError) {
      console.error('Unable to dispose renderer after initialization failure:', disposeError);
    }
    throw error;
  }
  return renderer;
}
