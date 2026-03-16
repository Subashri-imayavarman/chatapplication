const User = require('../models/User');
const Message = require('../models/Message');
const jwt = require('jsonwebtoken');
const { isDatabaseReady } = require('../middleware/databaseMiddleware');

const connectedUsers = new Map(); // userId -> socketId

const buildRoomId = (firstUserId, secondUserId) => {
  return [String(firstUserId), String(secondUserId)].sort().join('_');
};

const initializeSocket = (io) => {
  // Authentication middleware for socket
  io.use(async (socket, next) => {
    try {
      if (!isDatabaseReady()) {
        return next(new Error('Database unavailable'));
      }

      const token = socket.handshake.auth.token;
      if (!token) {
        return next(new Error('Authentication error'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select('-password');
      
      if (!user) {
        return next(new Error('User not found'));
      }

      socket.user = user;
      next();
    } catch (error) {
      next(new Error('Authentication error'));
    }
  });

  io.on('connection', (socket) => {
    console.log(`User connected: ${socket.user.username}`);
    
    // Store user connection
    connectedUsers.set(socket.user._id.toString(), socket.id);
    
    // Update user status to online
    User.findByIdAndUpdate(socket.user._id, { 
      isOnline: true,
      lastSeen: new Date()
    }).then(() => {
      // Broadcast online status to friends
      socket.broadcast.emit('user_connected', {
        userId: socket.user._id,
        username: socket.user.username
      });
    });

    // Join user to their personal room
    socket.join(socket.user._id.toString());

    // Handle joining chat room
    socket.on('join_room', ({ friendId }) => {
      const roomId = buildRoomId(socket.user._id, friendId);
      socket.join(roomId);
      console.log(`${socket.user.username} joined room: ${roomId}`);
    });

    socket.on('leave_room', ({ friendId }) => {
      const roomId = buildRoomId(socket.user._id, friendId);
      socket.leave(roomId);
    });

    // Handle sending message
    socket.on('send_message', async (data) => {
      try {
        const { receiverId, message } = data;

        // Save message to database
        const newMessage = new Message({
          senderId: socket.user._id,
          receiverId,
          message,
          seen: false
        });

        await newMessage.save();
        await newMessage.populate('senderId', 'username profileImage');
        await newMessage.populate('receiverId', 'username profileImage');

        // Create room ID
        const roomId = buildRoomId(socket.user._id, receiverId);

        // Emit to room
        io.to(roomId).emit('receive_message', {
          ...newMessage.toObject(),
          delivered: true
        });

        // If receiver is online, emit notification
        const receiverSocketId = connectedUsers.get(String(receiverId));
        if (receiverSocketId) {
          io.to(receiverSocketId).emit('message_notification', {
            senderId: socket.user._id,
            senderName: socket.user.username,
            message: message.substring(0, 50),
            timestamp: newMessage.createdAt
          });
        }

      } catch (error) {
        console.error('Socket message error:', error);
        socket.emit('error', { message: 'Failed to send message' });
      }
    });

    // Handle typing indicator
    socket.on('typing', ({ receiverId, isTyping }) => {
      const receiverSocketId = connectedUsers.get(String(receiverId));
      if (receiverSocketId) {
        io.to(receiverSocketId).emit('typing_indicator', {
          userId: socket.user._id,
          username: socket.user.username,
          isTyping
        });
      }
    });

    // Handle message seen
    socket.on('mark_seen', async ({ senderId, messageIds }) => {
      try {
        // Update messages as seen
        await Message.updateMany(
          {
            _id: { $in: messageIds },
            senderId,
            receiverId: socket.user._id
          },
          { seen: true }
        );

        // Notify sender that messages were seen
        const senderSocketId = connectedUsers.get(senderId);
        if (senderSocketId) {
          io.to(senderSocketId).emit('messages_seen', {
            byUserId: socket.user._id,
            messageIds
          });
        }
      } catch (error) {
        console.error('Mark seen error:', error);
      }
    });

    // Handle get online friends
    socket.on('get_online_friends', async ({ friendIds }) => {
      const onlineFriends = friendIds.filter(id => connectedUsers.has(id));
      socket.emit('online_friends', onlineFriends);
    });

    // Handle disconnection
    socket.on('disconnect', async () => {
      console.log(`User disconnected: ${socket.user.username}`);
      
      // Remove from connected users
      connectedUsers.delete(socket.user._id.toString());
      
      // Update user status
      await User.findByIdAndUpdate(socket.user._id, {
        isOnline: false,
        lastSeen: new Date()
      });

      // Broadcast offline status
      socket.broadcast.emit('user_disconnected', {
        userId: socket.user._id,
        lastSeen: new Date()
      });
    });

    // Handle errors
    socket.on('error', (error) => {
      console.error('Socket error:', error);
    });
  });

  // Helper function to get online users count
  const getOnlineUsersCount = () => connectedUsers.size;

  return {
    getOnlineUsersCount,
    connectedUsers
  };
};

module.exports = { initializeSocket };