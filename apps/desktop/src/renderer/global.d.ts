export {};

declare module "*.css" {
  const css: string;
  export default css;
}

declare global {
  interface Window {
    dailyDesktop?: {
      getRuntime: () => Promise<{
        platform: string;
        version: string;
        mode: string;
      }>;
    };
  }
}
