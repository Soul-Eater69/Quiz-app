const router = require('express').Router();
const { nanoid } = require('nanoid');
const Quiz = require('../models/Quiz');
const Submission = require('../models/Submission');
const { authenticate, requireAdmin } = require('../middleware/auth');
const sessionManager = require('../services/SessionManager');

// POST /api/quiz  — admin creates a quiz with questions
router.post('/', authenticate, requireAdmin, async (req, res) => {
  try {
    const { title, description, questions } = req.body;

    if (!title || !questions || questions.length < 1) {
      return res.status(400).json({ error: 'title and at least one question required' });
    }

    const quiz = await Quiz.create({
      title,
      description,
      createdBy: req.user._id,
      roomCode: nanoid(6).toUpperCase(),
      questions,
      status: 'draft',
    });

    res.status(201).json({ quiz });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/quiz/room/:roomCode/results  — look up quiz results by room code
// NOTE: must be defined before /:id to avoid conflict
router.get('/room/:roomCode/results', authenticate, async (req, res) => {
  try {
    const quiz = await Quiz.findOne({ roomCode: req.params.roomCode.toUpperCase() })
      .select('-questions.correctOption');
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });

    const submissions = await Submission.find({ quizId: quiz._id })
      .populate('userId', 'username')
      .sort({ totalScore: -1 });

    res.json({ quiz, submissions });
  } catch {
    res.status(500).json({ error: 'Failed to fetch results' });
  }
});

// GET /api/quiz  — admin lists their quizzes
router.get('/', authenticate, requireAdmin, async (req, res) => {
  try {
    const quizzes = await Quiz.find({ createdBy: req.user._id })
      .select('-questions.correctOption')  // don't leak answers in list
      .sort({ createdAt: -1 });
    res.json({ quizzes });
  } catch {
    res.status(500).json({ error: 'Failed to fetch quizzes' });
  }
});

// GET /api/quiz/:id  — get quiz detail (admin sees full data, student sees sanitized)
router.get('/:id', authenticate, async (req, res) => {
  try {
    const quiz = await Quiz.findById(req.params.id).populate('createdBy', 'username');
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });

    // Students must not see correct answers
    if (req.user.role !== 'admin' || String(quiz.createdBy._id) !== String(req.user._id)) {
      const sanitized = quiz.toObject();
      sanitized.questions = sanitized.questions.map((q) => {
        const { correctOption, ...safe } = q;
        return safe;
      });
      return res.json({ quiz: sanitized });
    }

    res.json({ quiz });
  } catch {
    res.status(500).json({ error: 'Failed to fetch quiz' });
  }
});

// PUT /api/quiz/:id  — admin updates quiz (only while in draft status)
router.put('/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const quiz = await Quiz.findOne({ _id: req.params.id, createdBy: req.user._id });
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (quiz.status !== 'draft') {
      return res.status(400).json({ error: 'Can only edit quizzes in draft status' });
    }

    const { title, description, questions } = req.body;
    if (title) quiz.title = title;
    if (description !== undefined) quiz.description = description;
    if (questions) quiz.questions = questions;

    await quiz.save();
    res.json({ quiz });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/quiz/:id/open  — admin opens the lobby (students can now join)
router.post('/:id/open', authenticate, requireAdmin, async (req, res) => {
  try {
    const quiz = await Quiz.findOne({ _id: req.params.id, createdBy: req.user._id });
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (quiz.status !== 'draft') {
      return res.status(400).json({ error: 'Quiz is not in draft status' });
    }
    if (quiz.questions.length === 0) {
      return res.status(400).json({ error: 'Quiz must have at least one question' });
    }

    quiz.status = 'waiting';
    await quiz.save();

    // Create the in-memory session (lobby state)
    sessionManager.createSession(quiz);

    res.json({ quiz, roomCode: quiz.roomCode });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/quiz/:id/start  — admin starts the quiz (begins question loop)
router.post('/:id/start', authenticate, requireAdmin, async (req, res) => {
  try {
    const quiz = await Quiz.findOne({ _id: req.params.id, createdBy: req.user._id });
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
    if (quiz.status !== 'waiting') {
      return res.status(400).json({ error: 'Quiz must be in waiting status to start' });
    }

    const session = sessionManager.getSession(quiz.roomCode);
    if (!session) return res.status(404).json({ error: 'Session not found — open the lobby first' });

    // Mark DB record as active; socket handler drives the question loop
    quiz.status = 'active';
    quiz.startedAt = new Date();
    await quiz.save();

    // Emit start event via the io instance attached to sessionManager
    sessionManager.startQuiz(quiz.roomCode);

    res.json({ message: 'Quiz started', roomCode: quiz.roomCode });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/quiz/:id/results  — final leaderboard + submissions after quiz ends
router.get('/:id/results', authenticate, async (req, res) => {
  try {
    const quiz = await Quiz.findById(req.params.id).select('-questions.correctOption');
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });

    const submissions = await Submission.find({ quizId: quiz._id })
      .populate('userId', 'username')
      .sort({ totalScore: -1 });

    res.json({ quiz, submissions });
  } catch {
    res.status(500).json({ error: 'Failed to fetch results' });
  }
});

module.exports = router;
