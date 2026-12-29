import { createApp } from './app.js';

const { server, io } = createApp();
const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`SafarGo running on http://localhost:${port}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => io.close(() => process.exit(0)));
}
