const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { isDatabaseReady } = require('./databaseMiddleware');

const protect = async (req, res, next) => {
  let token;

  if (!isDatabaseReady()) {
    return res.status(503).json({
      message: 'Database unavailable. Add your IP to MongoDB Atlas Network Access or switch to a local MongoDB instance.'
    });
  }

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    try {
      // Get token from header
      token = req.headers.authorization.split(' ')[1];

      // Verify token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      // Get user from token
      req.user = await User.findById(decoded.id).select('-password');

      if (!req.user) {
        return res.status(401).json({ message: 'User not found' });
      }

      next();
    } catch (error) {
      console.error(error);
      return res.status(401).json({ message: 'Not authorized' });
    }
  }

  if (!token) {
    return res.status(401).json({ message: 'Not authorized, no token' });
  }
};

module.exports = { protect };