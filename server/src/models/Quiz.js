const mongoose = require('mongoose');

const questionSchema = new mongoose.Schema({
  text: { type: String, required: true },
  options: {
    type: [String],
    validate: [(arr) => arr.length === 4, 'Exactly 4 options required'],
  },
  // Index of the correct option (0-3). Never sent to client during active quiz.
  correctOption: { type: Number, required: true, min: 0, max: 3 },
  timeLimit: { type: Number, default: 30, min: 5, max: 120 }, // seconds
  points: { type: Number, default: 100, min: 10 },
});

const quizSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  roomCode: { type: String, required: true, unique: true, uppercase: true },
  status: {
    type: String,
    enum: ['draft', 'waiting', 'active', 'finished'],
    default: 'draft',
  },
  questions: [questionSchema],
  startedAt: { type: Date },
  finishedAt: { type: Date },
}, { timestamps: true });

module.exports = mongoose.model('Quiz', quizSchema);
