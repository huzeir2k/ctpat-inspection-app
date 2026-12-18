const mongoose = require('mongoose');

/**
 * Connects to MongoDB. If that fails, development carries on without a database;
 * anywhere else the process exits.
 * @returns {Promise<typeof mongoose|null>} null when running without a database
 */
const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });
    console.log(`✓ MongoDB Connected: ${conn.connection.host}`);
    return conn;
  } catch (error) {
    console.error(`✗ MongoDB Connection Error: ${error.message}`);
    if (process.env.NODE_ENV !== 'development') process.exit(1);
    console.warn('⚠️  Running in development mode without MongoDB. Data will not persist.');
    return null;
  }
};

module.exports = { connectDB };
