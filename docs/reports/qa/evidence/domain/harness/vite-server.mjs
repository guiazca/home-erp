// Vite dev server for apps/web WITHOUT writing into the repository:
// no config file loading (configFile:false), cache and env dir in the auditor's folder.
const REPO = '<repo>';
const A = '$SP/agents/domain';
const { createServer } = await import(`${REPO}/apps/web/node_modules/vite/dist/node/index.js`);
const react = (await import(`${REPO}/apps/web/node_modules/@vitejs/plugin-react/dist/index.js`)).default;
const server = await createServer({
  configFile: false, root: `${REPO}/apps/web`, cacheDir: `${A}/vite-cache`, envDir: `${A}/harness`, plugins: [react()],
  server: { port: 5187, strictPort: true, host: '127.0.0.1', proxy: { '/api': { target: process.env.VITE_API_URL, changeOrigin: false } } },
});
await server.listen();
console.log('vite ready on http://127.0.0.1:5187 ->', process.env.VITE_API_URL);
