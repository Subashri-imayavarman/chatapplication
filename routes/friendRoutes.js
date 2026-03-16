const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const User = require('../models/User');

router.post('/add', protect, async (req, res) => {
  try {
    const { username } = req.body;

    if (!username) {
      return res.status(400).json({ message: 'Username is required' });
    }

    if (username === req.user.username) {
      return res.status(400).json({ message: 'You cannot add yourself as a friend' });
    }

    const friendToAdd = await User.findOne({ username });
    
    if (!friendToAdd) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (req.user.friends.includes(friendToAdd._id)) {
      return res.status(400).json({ message: 'User is already your friend' });
    }

    req.user.friends.push(friendToAdd._id);
    await req.user.save();

    friendToAdd.friends.push(req.user._id);
    await friendToAdd.save();

    res.status(201).json({
      message: 'Friend added successfully',
      friend: {
        _id: friendToAdd._id,
        id: friendToAdd._id,
        username: friendToAdd.username,
        profileImage: friendToAdd.profileImage,
        isOnline: friendToAdd.isOnline
      }
    });
  } catch (error) {
    console.error('Add friend error:', error);
    res.status(500).json({ message: 'Error adding friend' });
  }
});

router.get('/list', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .populate('friends', 'username profileImage isOnline lastSeen');
    
    const Message = require('../models/Message');
    
    const friendsWithDetails = await Promise.all(
      user.friends.map(async (friend) => {
        const lastMessage = await Message.findOne({
          $or: [
            { senderId: req.user._id, receiverId: friend._id },
            { senderId: friend._id, receiverId: req.user._id }
          ]
        }).sort({ createdAt: -1 });

        const unreadCount = await Message.countDocuments({
          senderId: friend._id,
          receiverId: req.user._id,
          seen: false
        });

        return {
          ...friend.toObject(),
          lastMessage: lastMessage ? {
            content: lastMessage.message,
            timestamp: lastMessage.createdAt,
            senderId: lastMessage.senderId
          } : null,
          unreadCount
        };
      })
    );

    res.json(friendsWithDetails);
  } catch (error) {
    console.error('Get friends error:', error);
    res.status(500).json({ message: 'Error fetching friends list' });
  }
});

router.delete('/remove/:friendId', protect, async (req, res) => {
  try {
    const friendId = req.params.friendId;

    req.user.friends = req.user.friends.filter(
      id => id.toString() !== friendId
    );
    await req.user.save();

    await User.findByIdAndUpdate(friendId, {
      $pull: { friends: req.user._id }
    });

    res.json({ message: 'Friend removed successfully' });
  } catch (error) {
    console.error('Remove friend error:', error);
    res.status(500).json({ message: 'Error removing friend' });
  }
});

module.exports = router;