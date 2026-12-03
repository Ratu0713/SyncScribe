// backend/src/server.js
import { config } from './config/env.js'; // keep this first: it loads backend/.env
import http from 'http';
import mongoose from 'mongoose';
import app from './app.js';
import { setupSyncServer } from './collab/syncServer.js';
import { startAccessSweeper } from './services/accessSweeper.js';


const server = http.createServer(app);

mongoose
  .connect(config.mongoUri)
  .then(() => {
    console.log('MongoDB connected successfully');
    setupSyncServer(server);
    server.listen(config.port,"0.0.0.0", () => {
      console.log(`Backend server listening on port ${config.port}`);
      startAccessSweeper();
    });
  })
  .catch((err) => {
    console.error('MongoDB connection failed:', err);
    process.exit(1); // stop instead of sitting there doing nothing
  });

