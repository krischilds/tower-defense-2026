import * as THREE from 'three/webgpu';
import { FORCE_WEBGL } from '../config';

export async function createRenderer(canvas: HTMLCanvasElement): Promise<THREE.WebGPURenderer> {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: FORCE_WEBGL });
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
