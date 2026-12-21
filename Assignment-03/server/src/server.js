import mongoose from 'mongoose';
import { PORT, MONGODB_URI } from './config.js';
import { createApp } from './app.js';
import Booking from './models/Booking.js';

async function main() {
  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  await Booking.init();                                  // make sure the unique slot index exists
  createApp().listen(PORT, () => console.log(`API listening on http://localhost:${PORT} (database: ${mongoose.connection.name})`));
}

main().catch((err) => {
  console.error('Could not start the server:', err.message);
  process.exit(1);
});
