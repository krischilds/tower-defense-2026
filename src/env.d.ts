declare const __BUILD_NAME__: string;
declare const __BUILD_TIMESTAMP__: string;

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<object, object, unknown>;
  export default component;
}
