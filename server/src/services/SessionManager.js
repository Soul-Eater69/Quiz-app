/**
 * SessionManager — server-side in-memory quiz state
 *
 * In a multi-server production setup this would live in Redis.
 * For this design it lives in process memory (single-server).
 *
 * QuizSession holds:
 *  - Full question data including correctOption (never leaked to client)
 *  - Per-participant score/answer tracking
 *  - Server-driven question timer (prevents client-side cheating)
 *
 * Rejoin flow:
 *  When a socket disconnects mid-quiz, the participant stays in the session
 *  with connected=false. On reconnect the client emits JOIN_QUIZ again;
 *  the handler calls session.rejoinParticipant() which returns the current
 *  question + remaining time so the client can resume seamlessly.
 */

const Quiz = require('../models/Quiz');
const Submission = require('../models/Submission');

// ─── Participant snapshot ────────────────────────────────────────────────────
class Participant {
  constructor({ userId, username, socketId }) {
    this.userId = String(userId);
    this.username = username;
    this.socketId = socketId;
    this.score = 0;
    this.connected = true;
    // questionId (string) → { selectedOption, isCorrect, timeTaken, pointsEarned }
    this.answers = new Map();
  }

  toPublic() {
    return {
      userId: this.userId,
      username: this.username,
      score: this.score,
      connected: this.connected,
      answeredCount: this.answers.size,
    };
  }
}

// ─── Quiz session ────────────────────────────────────────────────────────────
class QuizSession {
  constructor(quiz) {
    this.quizId = String(quiz._id);
    this.roomCode = quiz.roomCode;
    this.status = 'waiting'; // waiting | active | finished
    // Full questions kept server-side only
    this.questions = quiz.questions.map((q) => q.toObject ? q.toObject() : q);
    this.currentQuestionIndex = -1;
    this.questionStartTime = null;   // ms timestamp
    this._questionTimer = null;      // setTimeout reference
    this.participants = new Map();   // userId → Participant
    this._io = null;                 // set by SessionManager after socket setup
  }

  // ── Participant management ──────────────────────────────────────────────

  addOrRejoinParticipant({ userId, username, socketId }) {
    const existing = this.participants.get(String(userId));
    if (existing) {
      existing.socketId = socketId;
      existing.connected = true;
      return { isRejoin: true, participant: existing };
    }
    const p = new Participant({ userId, username, socketId });
    this.participants.set(String(userId), p);
    return { isRejoin: false, participant: p };
  }

  markDisconnected(userId) {
    const p = this.participants.get(String(userId));
    if (p) p.connected = false;
  }

  getParticipantBySocket(socketId) {
    for (const p of this.participants.values()) {
      if (p.socketId === socketId) return p;
    }
    return null;
  }

  // ── Question helpers ────────────────────────────────────────────────────

  /**
   * Returns the current question WITHOUT the correct answer.
   * Safe to send to clients.
   */
  currentQuestionForClient() {
    if (this.currentQuestionIndex < 0 || this.currentQuestionIndex >= this.questions.length) {
      return null;
    }
    const q = this.questions[this.currentQuestionIndex];
    return {
      questionId: String(q._id),
      text: q.text,
      options: q.options,
      timeLimit: q.timeLimit,
      points: q.points,
      questionNumber: this.currentQuestionIndex + 1,
      totalQuestions: this.questions.length,
    };
  }

  remainingTime() {
    if (!this.questionStartTime || this.currentQuestionIndex < 0) return 0;
    const q = this.questions[this.currentQuestionIndex];
    const elapsed = (Date.now() - this.questionStartTime) / 1000;
    return Math.max(0, q.timeLimit - elapsed);
  }

  // ── Answer processing ───────────────────────────────────────────────────

  /**
   * Record a participant's answer.
   * Returns { alreadyAnswered, correct, pointsEarned, totalScore } or null if invalid.
   */
  submitAnswer(userId, { questionId, selectedOption }) {
    const p = this.participants.get(String(userId));
    if (!p) return null;
    if (this.status !== 'active') return null;

    const q = this.questions[this.currentQuestionIndex];
    if (!q || String(q._id) !== questionId) return null;
    if (p.answers.has(questionId)) return { alreadyAnswered: true };

    const timeTaken = (Date.now() - this.questionStartTime) / 1000;
    const remaining = Math.max(0, q.timeLimit - timeTaken);
    const isCorrect = selectedOption === q.correctOption;

    let pointsEarned = 0;
    if (isCorrect) {
      // 50% base + 50% speed bonus
      pointsEarned = Math.round(q.points * (0.5 + 0.5 * (remaining / q.timeLimit)));
    }

    p.answers.set(questionId, { selectedOption, isCorrect, timeTaken, pointsEarned });
    p.score += pointsEarned;

    return { alreadyAnswered: false, correct: isCorrect, pointsEarned, totalScore: p.score };
  }

  // ── Leaderboard ─────────────────────────────────────────────────────────

  leaderboard() {
    return Array.from(this.participants.values())
      .sort((a, b) => b.score - a.score || a.username.localeCompare(b.username))
      .map((p, i) => ({ rank: i + 1, ...p.toPublic() }));
  }

  // ── Quiz flow (called by SessionManager) ────────────────────────────────

  _clearTimer() {
    if (this._questionTimer) {
      clearTimeout(this._questionTimer);
      this._questionTimer = null;
    }
  }

  /**
   * Advance to the next question.
   * Emits QUESTION_END for the previous question (with correct answer),
   * then emits QUESTION_START for the new one, or QUIZ_END if done.
   */
  advanceQuestion() {
    this._clearTimer();

    const prevIndex = this.currentQuestionIndex;
    const io = this._io;

    // Emit end-of-question reveal for the previous question
    if (prevIndex >= 0) {
      const prevQ = this.questions[prevIndex];
      io.to(this.roomCode).emit('QUESTION_END', {
        questionId: String(prevQ._id),
        correctOption: prevQ.correctOption,
        leaderboard: this.leaderboard(),
      });
    }

    this.currentQuestionIndex += 1;

    // No more questions → end the quiz
    if (this.currentQuestionIndex >= this.questions.length) {
      this._endQuiz();
      return;
    }

    // Brief pause between question-end reveal and next question start
    setTimeout(() => {
      this.questionStartTime = Date.now();
      const q = this.currentQuestionForClient();

      io.to(this.roomCode).emit('QUESTION_START', {
        ...q,
        startTime: this.questionStartTime,
      });

      // Server-side timer: auto-advance when time is up
      this._questionTimer = setTimeout(() => {
        this.advanceQuestion();
      }, this.questions[this.currentQuestionIndex].timeLimit * 1000);
    }, prevIndex >= 0 ? 4000 : 0); // 4s reveal window between questions
  }

  _endQuiz() {
    this.status = 'finished';
    this._io.to(this.roomCode).emit('QUIZ_END', {
      finalLeaderboard: this.leaderboard(),
    });
    // Persist results asynchronously
    this._persistResults().catch((err) =>
      console.error('Failed to persist quiz results:', err)
    );
  }

  async _persistResults() {
    const finalLeaderboard = this.leaderboard();

    const ops = Array.from(this.participants.values()).map((p) => {
      const rank = finalLeaderboard.find((l) => l.userId === p.userId)?.rank ?? 0;
      const answers = Array.from(p.answers.entries()).map(([questionId, a]) => ({
        questionId,
        ...a,
      }));

      return {
        updateOne: {
          filter: { quizId: this.quizId, userId: p.userId },
          update: {
            $set: {
              answers,
              totalScore: p.score,
              rank,
              completedAt: new Date(),
            },
          },
          upsert: true,
        },
      };
    });

    if (ops.length > 0) {
      await Submission.bulkWrite(ops);
    }

    // Mark quiz as finished in DB
    await Quiz.findByIdAndUpdate(this.quizId, {
      status: 'finished',
      finishedAt: new Date(),
    });
  }
}

// ─── Singleton manager ───────────────────────────────────────────────────────
class SessionManager {
  constructor() {
    this.sessions = new Map();  // roomCode → QuizSession
    this.io = null;             // set once socket.io is initialised
  }

  setIO(io) {
    this.io = io;
  }

  createSession(quiz) {
    const session = new QuizSession(quiz);
    this.sessions.set(quiz.roomCode, session);
    return session;
  }

  getSession(roomCode) {
    return this.sessions.get(roomCode) ?? null;
  }

  getSessionByQuizId(quizId) {
    for (const s of this.sessions.values()) {
      if (s.quizId === String(quizId)) return s;
    }
    return null;
  }

  startQuiz(roomCode) {
    const session = this.sessions.get(roomCode);
    if (!session) throw new Error('Session not found');
    session._io = this.io;
    session.status = 'active';
    this.io.to(roomCode).emit('QUIZ_START', { message: 'Quiz is starting!' });
    // Short countdown before first question
    setTimeout(() => session.advanceQuestion(), 3000);
  }

  // Expose a trimmed view for REST responses (no internal timer refs, etc.)
  getSessionState(roomCode) {
    const s = this.sessions.get(roomCode);
    if (!s) return null;
    return {
      roomCode: s.roomCode,
      status: s.status,
      currentQuestionIndex: s.currentQuestionIndex,
      participants: Array.from(s.participants.values()).map((p) => p.toPublic()),
      leaderboard: s.leaderboard(),
    };
  }
}

// Singleton export — shared across routes + socket handlers
module.exports = new SessionManager();
