import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api/axios';
import { useAuth } from '../contexts/AuthContext';

const STATUS_LABEL = {
  draft: 'Draft',
  waiting: 'Lobby Open',
  active: 'Live',
  finished: 'Finished',
};

const STATUS_CLASS = {
  draft: 'badge-gray',
  waiting: 'badge-blue',
  active: 'badge-green',
  finished: 'badge-purple',
};

const AdminDashboard = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [quizzes, setQuizzes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchQuizzes = async () => {
    try {
      const { data } = await api.get('/quiz');
      setQuizzes(data.quizzes);
    } catch {
      setError('Failed to load quizzes');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchQuizzes(); }, []);

  const openLobby = async (quizId) => {
    try {
      const { data } = await api.post(`/quiz/${quizId}/open`);
      setQuizzes((prev) =>
        prev.map((q) => (q._id === quizId ? { ...q, status: 'waiting', roomCode: data.quiz.roomCode } : q))
      );
      alert(`Lobby open! Room code: ${data.roomCode}`);
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to open lobby');
    }
  };

  const startQuiz = async (quizId) => {
    try {
      await api.post(`/quiz/${quizId}/start`);
      const quiz = quizzes.find((q) => q._id === quizId);
      if (quiz) navigate(`/quiz/${quiz.roomCode}`);
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to start quiz');
    }
  };

  return (
    <div className="dashboard">
      <header className="dashboard-header">
        <h1 className="brand">QuizLive Admin</h1>
        <div className="header-right">
          <span className="username">Hi, {user.username}</span>
          <button className="btn btn-ghost" onClick={logout}>Sign out</button>
        </div>
      </header>

      <main className="dashboard-main">
        <div className="dashboard-title-row">
          <h2>My Quizzes</h2>
          <Link to="/admin/quiz/new" className="btn btn-primary">+ New Quiz</Link>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        {loading ? (
          <div className="loading">Loading…</div>
        ) : quizzes.length === 0 ? (
          <div className="empty-state">
            <p>No quizzes yet. Create one to get started!</p>
            <Link to="/admin/quiz/new" className="btn btn-primary">Create Quiz</Link>
          </div>
        ) : (
          <div className="quiz-grid">
            {quizzes.map((quiz) => (
              <div key={quiz._id} className="quiz-card">
                <div className="quiz-card-header">
                  <h3>{quiz.title}</h3>
                  <span className={`badge ${STATUS_CLASS[quiz.status]}`}>
                    {STATUS_LABEL[quiz.status]}
                  </span>
                </div>
                <p className="quiz-meta">
                  {quiz.questions?.length ?? 0} questions
                  {quiz.roomCode && (
                    <> · Room: <strong>{quiz.roomCode}</strong></>
                  )}
                </p>
                <div className="quiz-card-actions">
                  {quiz.status === 'draft' && (
                    <>
                      <Link to={`/admin/quiz/${quiz._id}/edit`} className="btn btn-ghost btn-sm">Edit</Link>
                      <button className="btn btn-secondary btn-sm" onClick={() => openLobby(quiz._id)}>
                        Open Lobby
                      </button>
                    </>
                  )}
                  {quiz.status === 'waiting' && (
                    <>
                      <span className="room-code-pill">{quiz.roomCode}</span>
                      <button className="btn btn-primary btn-sm" onClick={() => startQuiz(quiz._id)}>
                        Start Quiz
                      </button>
                    </>
                  )}
                  {quiz.status === 'active' && (
                    <button className="btn btn-secondary btn-sm" onClick={() => navigate(`/quiz/${quiz.roomCode}`)}>
                      View Live
                    </button>
                  )}
                  {quiz.status === 'finished' && (
                    <Link to={`/quiz/${quiz.roomCode}/results`} className="btn btn-ghost btn-sm">
                      Results
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};

export default AdminDashboard;
