import React, { useEffect, useState } from 'react';
import { useParams, useLocation, Link } from 'react-router-dom';
import api from '../api/axios';
import { useAuth } from '../contexts/AuthContext';

const Results = () => {
  const { roomCode } = useParams();
  const { state } = useLocation(); // may have finalLeaderboard from QuizRoom redirect
  const { user, isAdmin } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    // If we have the leaderboard from the socket event use it immediately,
    // but still fetch full results from the server for submission details
    const fetchResults = async () => {
      try {
        const { data: quizData } = await api.get(`/quiz/room/${roomCode}/results`);
        setData(quizData);
      } catch {
        setError('Could not load full results from server.');
      } finally {
        setLoading(false);
      }
    };

    fetchResults();
  }, [roomCode]);

  const leaderboard = data?.submissions?.map((s, i) => ({
    rank: i + 1,
    username: s.userId?.username ?? 'Unknown',
    userId: String(s.userId?._id ?? s.userId),
    score: s.totalScore,
  })) ?? state?.finalLeaderboard ?? [];

  return (
    <div className="results-page">
      <header className="dashboard-header">
        <h1 className="brand">QuizLive</h1>
        <Link to={isAdmin ? '/admin' : '/join'} className="btn btn-ghost">
          {isAdmin ? 'Dashboard' : 'Join another'}
        </Link>
      </header>

      <main className="results-main">
        <h2>Results{data?.quiz ? `: ${data.quiz.title}` : ''}</h2>

        {error && <div className="alert alert-error">{error}</div>}

        <div className="results-leaderboard">
          {leaderboard.map((entry) => (
            <div
              key={entry.userId}
              className={`result-row ${entry.userId === String(user?._id) ? 'result-row-me' : ''}`}
            >
              <span className="result-rank">#{entry.rank}</span>
              <span className="result-name">{entry.username}</span>
              <span className="result-score">{entry.score} pts</span>
            </div>
          ))}
          {leaderboard.length === 0 && !loading && (
            <p className="empty-state">No results available.</p>
          )}
          {loading && <div className="loading">Loading results…</div>}
        </div>
      </main>
    </div>
  );
};

export default Results;
