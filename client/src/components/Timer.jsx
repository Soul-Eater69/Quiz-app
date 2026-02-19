import React, { useState, useEffect, useRef } from 'react';

/**
 * Timer
 *
 * Computes remaining seconds from a server-provided startTime + timeLimit,
 * so it stays in sync even after a page refresh or rejoin.
 *
 * Props:
 *  startTime — ms timestamp (Date.now() on server when question started)
 *  timeLimit — total seconds for this question
 *  onExpire  — called once when the local countdown hits 0
 */
const Timer = ({ startTime, timeLimit, onExpire }) => {
  const [remaining, setRemaining] = useState(timeLimit);
  const expiredRef = useRef(false);

  useEffect(() => {
    expiredRef.current = false;

    const tick = () => {
      const elapsed = (Date.now() - startTime) / 1000;
      const left = Math.max(0, timeLimit - elapsed);
      setRemaining(left);

      if (left === 0 && !expiredRef.current) {
        expiredRef.current = true;
        onExpire?.();
      }
    };

    tick();
    const id = setInterval(tick, 200); // 200ms for smooth display
    return () => clearInterval(id);
  }, [startTime, timeLimit, onExpire]);

  const pct = (remaining / timeLimit) * 100;
  const urgent = remaining <= 5;
  const warning = remaining <= 10;

  return (
    <div className={`timer ${urgent ? 'timer-urgent' : warning ? 'timer-warning' : ''}`}>
      <svg className="timer-ring" viewBox="0 0 36 36">
        <circle className="timer-ring-bg" cx="18" cy="18" r="15.9" />
        <circle
          className="timer-ring-fill"
          cx="18"
          cy="18"
          r="15.9"
          strokeDasharray={`${pct} 100`}
          style={{ transition: 'stroke-dasharray 0.2s linear' }}
        />
      </svg>
      <span className="timer-value">{Math.ceil(remaining)}</span>
    </div>
  );
};

export default Timer;
