const mongoose = require('mongoose');

const isDatabaseReady = () => mongoose.connection.readyState === 1;

const requireDatabase = (req, res, next) => {
  if (isDatabaseReady()) {
    next();
    return;
  }

  res.status(503).json({
    message: 'Database unavailable. Add your IP to MongoDB Atlas Network Access or switch to a local MongoDB instance.'
  });
};

module.exports = {
  isDatabaseReady,
  requireDatabase
};