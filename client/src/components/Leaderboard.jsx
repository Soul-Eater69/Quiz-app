import React from 'react';

const MEDAL = ['🥇', '🥈', '🥉'];

/**
 * Leaderboard
 *
 * Props:
 *  entries       — [{ rank, userId, username, score, answeredCount, connected }]
 *  currentUserId — highlight the current user's row
 */
const Leaderboard = ({ entries, currentUserId }) => {
  return (
    <div className="leaderboard">
      <h3 className="leaderboard-title">Leaderboard</h3>
      <ol className="leaderboard-list">
        {entries.map((entry) => (
          <li
            key={entry.userId}
            className={`leaderboard-row ${entry.userId === currentUserId ? 'leaderboard-row-me' : ''} ${!entry.connected ? 'leaderboard-row-offline' : ''}`}
          >
            <span className="leaderboard-rank">
              {entry.rank <= 3 ? MEDAL[entry.rank - 1] : entry.rank}
            </span>
            <span className="leaderboard-name">
              {entry.username}
              {entry.userId === currentUserId && <span className="you-badge">you</span>}
              {!entry.connected && <span className="offline-badge">offline</span>}
            </span>
            <span className="leaderboard-score">{entry.score}</span>
          </li>
        ))}
        {entries.length === 0 && (
          <li className="leaderboard-empty">No participants yet</li>
        )}
      </ol>
    </div>
  );
};

export default Leaderboard;
