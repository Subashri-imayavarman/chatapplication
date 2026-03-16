const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const http = require('http');
const socketIO = require('socket.io');
require('dotenv').config();

// Import routes
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const friendRoutes = require('./routes/friendRoutes');
const messageRoutes = require('./routes/messageRoutes');
const { requireDatabase } = require('./middleware/databaseMiddleware');

// Import socket handler
const { initializeSocket } = require('./socket/socketHandler');

const app = express();
const server = http.createServer(app);
const isAllowedLocalhostOrigin = (origin) => {
  if (!origin) return true;
  return /^http:\/\/localhost:\d+$/.test(origin);
};

const io = socketIO(server, {
  cors: {
    origin: (origin, callback) => {
      if (isAllowedLocalhostOrigin(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('Not allowed by CORS'));
    },
    methods: ["GET", "POST"],
    credentials: true
  }
});

// Middleware
app.use(cors({
  origin: (origin, callback) => {
    if (isAllowedLocalhostOrigin(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error('Not allowed by CORS'));
  },
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', requireDatabase, userRoutes);
app.use('/api/friends', requireDatabase, friendRoutes);
app.use('/api/messages', requireDatabase, messageRoutes);

app.get('/api/health', (req, res) => {
  const databaseConnected = mongoose.connection.readyState === 1;

  res.status(databaseConnected ? 200 : 503).json({
    server: 'ok',
    database: databaseConnected ? 'connected' : 'unavailable'
  });
});

// Initialize Socket.IO
initializeSocket(io);

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ message: 'Something went wrong!' });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ message: `Route ${req.method} ${req.originalUrl} not found` });
});

// Use PORT from env or fallback to 5001
const PORT = Number(process.env.PORT) || 5001;
const MONGODB_URI = process.env.MONGODB_URI;
const MONGO_RETRY_DELAY_MS = 10000;
let isMongoConnectInProgress = false;

const logMongoConnectionHelp = (err) => {
  console.error('MongoDB connection error:', err);

  if (!MONGODB_URI) {
    console.error('Set MONGODB_URI in chatapplication/.env before starting the backend.');
    console.error('Example local value: mongodb://127.0.0.1:27017/whatsapp_clone');
    return;
  }

  const isAtlasUri = MONGODB_URI.includes('mongodb+srv://') || MONGODB_URI.includes('mongodb.net');

  if (isAtlasUri) {
    console.error('MongoDB Atlas appears to be rejecting this machine.');
    console.error('Add your current IP address in Atlas Network Access, or switch MONGODB_URI to a local MongoDB instance for development.');
    return;
  }

  console.error('Check that your MongoDB server is running and that MONGODB_URI points to the correct host and database.');
};

const connectToMongo = async () => {
  if (isMongoConnectInProgress || mongoose.connection.readyState === 1) {
    return;
  }

  isMongoConnectInProgress = true;

  try {
    await mongoose.connect(MONGODB_URI);
    console.log('MongoDB connected successfully');
  } catch (err) {
    logMongoConnectionHelp(err);
    console.error(`Retrying MongoDB connection in ${MONGO_RETRY_DELAY_MS / 1000} seconds.`);
  } finally {
    isMongoConnectInProgress = false;
  }
};

const startServer = async () => {
  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });

  await connectToMongo();
  setInterval(connectToMongo, MONGO_RETRY_DELAY_MS);
};

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is busy. Stop the process using this port and restart the server.`);
    process.exit(1);
  }

  console.error('Server error:', err);
  process.exit(1);
});

startServer();