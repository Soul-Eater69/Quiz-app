const mongoose = require('mongoose');

// Persisted after quiz ends — one doc per participant per quiz
const submissionSchema = new mongoose.Schema({
  quizId: { type: mongoose.Schema.Types.ObjectId, ref: 'Quiz', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  answers: [
    {
      questionId: mongoose.Schema.Types.ObjectId,
      selectedOption: Number,   // null if unanswered
      isCorrect: Boolean,
      timeTaken: Number,        // seconds
      pointsEarned: Number,
    },
  ],
  totalScore: { type: Number, default: 0 },
  rank: { type: Number },
  completedAt: { type: Date, default: Date.now },
});

submissionSchema.index({ quizId: 1, userId: 1 }, { unique: true });

module.exports = mongoose.model('Submission', submissionSchema);
