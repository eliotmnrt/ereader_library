import app from './app.js';

const port = process.env.PORT || 3000;

const server = app.listen(port, () => {
  console.log(`Server is running on http://localhost:${port}`);
});

// node runs as PID 1 in the container, where SIGTERM is ignored by default
process.on('SIGTERM', () => server.close());
